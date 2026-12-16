import { NextResponse } from "next/server";
import { z } from "zod";
import { autocomplete, placeDetails, textSearch } from "@/lib/google/client";
import { fromPlace, nameAppearsIn } from "@/lib/result";
import { badRequest, googleFailure, limited } from "@/lib/server/http";

export const runtime = "nodejs";

const LatLng = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("autocomplete"), input: z.string().trim().min(3).max(200), sessionToken: z.string().uuid(), bias: LatLng.nullish() }),
  z.object({ action: z.literal("details"), placeId: z.string().min(10).max(300), sessionToken: z.string().uuid().optional() }),
  z.object({ action: z.literal("text"), query: z.string().trim().min(2).max(300), bias: LatLng.nullish() }),
]);

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest("Invalid Places request.");
  const b = parsed.data;
  // Autocomplete fires while typing (debounced in the browser), so it gets a higher limit.
  const tooMany = limited(req, `places-${b.action}`, b.action === "autocomplete" ? 120 : 40);
  if (tooMany) return tooMany;
  try {
    if (b.action === "autocomplete") {
      return NextResponse.json({ status: "OK", suggestions: await autocomplete(b.input, b.sessionToken, b.bias ?? null) });
    }
    if (b.action === "details") {
      const p = await placeDetails(b.placeId, b.sessionToken);
      return NextResponse.json({ status: "OK", result: fromPlace(p, "Google Place Details for your selected suggestion", null) });
    }
    const places = await textSearch(b.query, b.bias ?? null);
    const results = places.map((p) => fromPlace(p, "Google Places text search", nameAppearsIn(p.displayName?.text, b.query))).filter(Boolean);
    return NextResponse.json({ status: results.length ? "OK" : "ZERO_RESULTS", results });
  } catch (e) {
    return googleFailure(e);
  }
}
