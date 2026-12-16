import { NextResponse } from "next/server";
import { z } from "zod";
import { GoogleApiError } from "@/lib/google/errors";
import { reverseChain } from "@/lib/reverse";
import { fromGeocoding } from "@/lib/result";
import { badRequest, googleFailure, limited } from "@/lib/server/http";

export const runtime = "nodejs";

const Body = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

/** Address at a point: Delhivery, Ola Maps, Geoapify, LocationIQ, then Google, whichever are configured. */
export async function POST(req: Request) {
  const tooMany = limited(req, "reverse", 60);
  if (tooMany) return tooMany;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest("Send { lat, lng } as numbers.");
  const p = parsed.data;
  const q = `${p.lat},${p.lng}`;
  const tries = reverseChain(p.lat, p.lng);
  if (!tries.length) {
    return googleFailure(
      new GoogleApiError("reverse-geocoding", "MISSING_KEY", "No address service is configured", null, "Add OLA_MAPS_API_KEY, LOCATIONIQ_API_KEY, GEOAPIFY_API_KEY or DELHIVERY_MAPS_API_KEY in Render → Environment, then redeploy."),
    );
  }
  let lastErr: unknown = null;
  for (const [by, run] of tries) {
    try {
      const r = await run();
      if (r && r.results.length) {
        const isGoogle = by === "Google";
        return NextResponse.json({
          status: r.status,
          by,
          results: r.results.slice(0, 5).map((g) => (isGoogle ? fromGeocoding(g, r.status, q) : { ...fromGeocoding(g, r.status, q), placeId: null, googleStatus: null })),
        });
      }
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr) return googleFailure(lastErr);
  return NextResponse.json({ status: "ZERO_RESULTS", by: null, results: [] });
}
