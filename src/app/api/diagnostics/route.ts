import { NextResponse } from "next/server";
import { autocomplete, geocode, reverseGeocode, serverKey, textSearch } from "@/lib/google/client";
import { API_LABEL, GoogleApiError, type GoogleApi } from "@/lib/google/errors";
import { limited } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface Check {
  api: GoogleApi;
  label: string;
  ok: boolean;
  status: string;
  httpStatus: number | null;
  message: string;
  hint: string;
  ms: number;
}

async function check(api: GoogleApi, fn: () => Promise<string>): Promise<Check> {
  const t0 = Date.now();
  try {
    const status = await fn();
    return { api, label: API_LABEL[api], ok: true, status, httpStatus: 200, message: "", hint: "Working.", ms: Date.now() - t0 };
  } catch (e) {
    if (e instanceof GoogleApiError) {
      return { api, label: API_LABEL[api], ok: false, status: e.status, httpStatus: e.httpStatus, message: e.googleMessage, hint: e.hint, ms: Date.now() - t0 };
    }
    return { api, label: API_LABEL[api], ok: false, status: "SERVER_ERROR", httpStatus: null, message: (e as Error).message, hint: "Unexpected server error.", ms: Date.now() - t0 };
  }
}

/** Shows only whether a key is set and its last 4 characters, never the key. */
function keyHint(k: string | null) {
  if (!k) return null;
  return { length: k.length, endsWith: k.slice(-4), looksLikeGoogleKey: /^AIza[0-9A-Za-z_-]{35}$/.test(k) };
}

export async function GET(req: Request) {
  const tooMany = limited(req, "diagnostics", 6);
  if (tooMany) return tooMany;
  const key = serverKey();
  const browserKeySet = !!process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY?.trim();
  if (!key) {
    return NextResponse.json({ serverKey: null, browserKeySet, checks: [] as Check[], checkedAt: new Date().toISOString() });
  }
  const checks = await Promise.all([
    check("geocoding", async () => (await geocode("MG Road, Bengaluru")).status),
    check("reverse-geocoding", async () => (await reverseGeocode({ lat: 12.9756, lng: 77.6066 })).status),
    check("places-text-search", async () => ((await textSearch("Cubbon Park Bengaluru", null)).length ? "OK" : "ZERO_RESULTS")),
    check("places-autocomplete", async () => ((await autocomplete("Koramangala", crypto.randomUUID(), null)).length ? "OK" : "ZERO_RESULTS")),
  ]);
  return NextResponse.json({ serverKey: keyHint(key), browserKeySet, checks, checkedAt: new Date().toISOString() });
}
