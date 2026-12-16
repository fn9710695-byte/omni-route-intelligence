import { NextResponse } from "next/server";
import { z } from "zod";
import { rankCandidates } from "@/lib/analyze";
import { geocode, textSearch } from "@/lib/google/client";
import { GoogleApiError } from "@/lib/google/errors";
import { fromGeocoding, fromPlace, nameAppearsIn, type LocationResult } from "@/lib/result";
import { badRequest, googleFailure, limited } from "@/lib/server/http";

export const runtime = "nodejs";

const Body = z.object({
  address: z.string().trim().min(2).max(400),
  bias: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullish(),
});

/**
 * Address → coordinates. Runs Google Geocoding, and Places text search for business or
 * building names, then lists every candidate with its own evidence. No averaging.
 */
export async function POST(req: Request) {
  const tooMany = limited(req, "geocode", 30);
  if (tooMany) return tooMany;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest("Send { address } with 2–400 characters.");
  const { address, bias } = parsed.data;

  const [geo, places] = await Promise.allSettled([geocode(address), textSearch(address, bias ?? null)]);
  const errors: ReturnType<GoogleApiError["toJSON"]>[] = [];
  const cands: LocationResult[] = [];
  let geocodingStatus: string | null = null;
  if (geo.status === "fulfilled") {
    geocodingStatus = geo.value.status;
    for (const r of geo.value.results.slice(0, 4)) cands.push(fromGeocoding(r, geo.value.status, address));
  } else if (geo.reason instanceof GoogleApiError) errors.push(geo.reason.toJSON());
  else return googleFailure(geo.reason);
  if (places.status === "fulfilled") {
    for (const p of places.value.slice(0, 4)) {
      const r = fromPlace(p, "Google Places text search", nameAppearsIn(p.displayName?.text, address));
      if (r) cands.push(r);
    }
  } else if (places.reason instanceof GoogleApiError) errors.push(places.reason.toJSON());

  // Both Google calls failed: report the error, never an empty "success".
  if (geo.status === "rejected" && places.status === "rejected") return googleFailure(geo.reason);

  const looksLikeName = /^[A-Za-z][A-Za-z&'. -]{2,40}\s/.test(address) && !/^\d/.test(address);
  const ranked = rankCandidates(cands, looksLikeName ? address : null);
  return NextResponse.json({
    query: address,
    geocodingStatus,
    primary: ranked[0] ?? null,
    alternatives: ranked.slice(1, 6),
    googleErrors: errors,
    status: ranked.length ? "OK" : "ZERO_RESULTS",
  });
}
