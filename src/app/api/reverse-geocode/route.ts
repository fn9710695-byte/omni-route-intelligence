import { NextResponse } from "next/server";
import { z } from "zod";
import { reverseGeocode } from "@/lib/google/client";
import { fromGeocoding } from "@/lib/result";
import { badRequest, googleFailure, limited } from "@/lib/server/http";

export const runtime = "nodejs";

const Body = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

export async function POST(req: Request) {
  const tooMany = limited(req, "reverse", 60);
  if (tooMany) return tooMany;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest("Send { lat, lng } as numbers.");
  try {
    const r = await reverseGeocode(parsed.data);
    const q = `${parsed.data.lat},${parsed.data.lng}`;
    return NextResponse.json({
      status: r.status,
      results: r.results.slice(0, 5).map((g) => fromGeocoding(g, r.status, q)),
    });
  } catch (e) {
    return googleFailure(e);
  }
}
