import { NextResponse } from "next/server";
import { z } from "zod";
import { reverseGeocode, serverKey } from "@/lib/google/client";
import { GoogleApiError } from "@/lib/google/errors";
import { delhiveryKey, delhiveryReverse } from "@/lib/providers/delhivery";
import { geoapifyKey, geoapifyReverse } from "@/lib/providers/geoapify";
import { geoapifyAsGoogle } from "@/lib/analyze";
import { fromGeocoding } from "@/lib/result";
import { badRequest, googleFailure, limited } from "@/lib/server/http";

export const runtime = "nodejs";

const Body = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

/** Address at a point: Delhivery, then Geoapify, then Google only if its key is set. */
export async function POST(req: Request) {
  const tooMany = limited(req, "reverse", 60);
  if (tooMany) return tooMany;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest("Send { lat, lng } as numbers.");
  const p = parsed.data;
  const q = `${p.lat},${p.lng}`;
  let lastErr: unknown = null;
  if (delhiveryKey()) {
    try {
      const r = await delhiveryReverse(p.lat, p.lng);
      if (r && r.results.length) {
        return NextResponse.json({ status: r.status, by: "Delhivery", results: r.results.slice(0, 5).map((g) => ({ ...fromGeocoding(g, r.status, q), placeId: null })) });
      }
    } catch (e) {
      lastErr = e;
    }
  }
  if (geoapifyKey()) {
    try {
      const r = geoapifyAsGoogle(await geoapifyReverse(p.lat, p.lng));
      if (r && r.results.length) {
        return NextResponse.json({ status: r.status, by: "Geoapify", results: r.results.slice(0, 5).map((g) => ({ ...fromGeocoding(g, r.status, q), placeId: null })) });
      }
    } catch (e) {
      lastErr = e;
    }
  }
  if (serverKey()) {
    try {
      const r = await reverseGeocode(p);
      return NextResponse.json({ status: r.status, by: "Google", results: r.results.slice(0, 5).map((g) => fromGeocoding(g, r.status, q)) });
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr) return googleFailure(lastErr);
  if (!delhiveryKey() && !geoapifyKey() && !serverKey()) {
    return googleFailure(
      new GoogleApiError("reverse-geocoding", "MISSING_KEY", "No address service is configured", null, "Add DELHIVERY_MAPS_API_KEY or GEOAPIFY_API_KEY in Vercel → Settings → Environment Variables, then redeploy."),
    );
  }
  return NextResponse.json({ status: "ZERO_RESULTS", by: null, results: [] });
}
