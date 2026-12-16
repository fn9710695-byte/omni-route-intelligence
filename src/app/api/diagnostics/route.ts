import { NextResponse } from "next/server";
import { autocomplete, geocode, reverseGeocode, serverKey, textSearch } from "@/lib/google/client";
import { API_LABEL, GoogleApiError, type GoogleApi } from "@/lib/google/errors";
import { limited } from "@/lib/server/http";
import { delhiveryAutosuggest, delhiveryGeocode, delhiveryKey, delhiveryReverse } from "@/lib/providers/delhivery";
import { mapplsGeocode, mapplsKey } from "@/lib/providers/mappls";
import { geoapifyAutocomplete, geoapifyKey, geoapifyReverse, geoapifySearch } from "@/lib/providers/geoapify";
import { locationiqAutocomplete, locationiqKey, locationiqReverse, locationiqSearch } from "@/lib/providers/locationiq";
import { nominatimEnabled, nominatimSearch } from "@/lib/providers/nominatim";
import { olaAutocomplete, olaGeocode, olaKey, olaReverse } from "@/lib/providers/olamaps";
import { opencageGeocode, opencageKey } from "@/lib/providers/opencage";
import { tomtomAutocomplete, tomtomGeocode, tomtomKey, tomtomReverse } from "@/lib/providers/tomtom";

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
  // Delhivery's public gateway allows 50 requests a day, so the full Delhivery check is opt-in.
  const full = new URL(req.url).searchParams.get("full") === "1";
  const key = serverKey();
  const browserKeySet = !!process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY?.trim();
  const dKey = delhiveryKey();
  const mKey = mapplsKey();
  const gaKey = geoapifyKey();
  const olKey = olaKey();
  const lqKey = locationiqKey();
  const jobs: Array<Promise<Check | Check[]>> = [];
  if (olKey) {
    jobs.push(
      check("ola-geocode", async () => ((await olaGeocode("MG Road, Bengaluru 560001", null))?.length ? "OK" : "ZERO_RESULTS")),
      check("ola-reverse", async () => ((await olaReverse(12.9756, 77.6066))?.results.length ? "OK" : "ZERO_RESULTS")),
      check("ola-autocomplete", async () => ((await olaAutocomplete("Koramangala", null))?.length ? "OK" : "ZERO_RESULTS")),
    );
  }
  const ttKey = tomtomKey();
  const ocKey = opencageKey();
  const nom = nominatimEnabled();
  if (ttKey) {
    jobs.push(
      check("tomtom-geocode", async () => ((await tomtomGeocode("MG Road, Bengaluru 560001", null))?.length ? "OK" : "ZERO_RESULTS")),
      check("tomtom-reverse", async () => ((await tomtomReverse(12.9756, 77.6066))?.length ? "OK" : "ZERO_RESULTS")),
      check("tomtom-autocomplete", async () => ((await tomtomAutocomplete("Koramangala", null))?.length ? "OK" : "ZERO_RESULTS")),
    );
  }
  // OpenCage's trial allows 1 request a second and Nominatim's server 1 a second: one check each.
  if (ocKey) jobs.push(check("opencage-geocode", async () => ((await opencageGeocode("MG Road, Bengaluru 560001", null))?.length ? "OK" : "ZERO_RESULTS")));
  if (nom) jobs.push(check("nominatim-geocode", async () => ((await nominatimSearch("MG Road, Bengaluru"))?.length ? "OK" : "ZERO_RESULTS")));
  if (lqKey) {
    // LocationIQ's free plan allows 2 requests a second, so these three run one after another.
    jobs.push(
      (async () => {
        const out: Check[] = [];
        out.push(await check("locationiq-geocode", async () => ((await locationiqSearch("MG Road, Bengaluru 560001", null))?.length ? "OK" : "ZERO_RESULTS")));
        await new Promise((r) => setTimeout(r, 600));
        out.push(await check("locationiq-reverse", async () => ((await locationiqReverse(12.9756, 77.6066))?.length ? "OK" : "ZERO_RESULTS")));
        await new Promise((r) => setTimeout(r, 600));
        out.push(await check("locationiq-autocomplete", async () => ((await locationiqAutocomplete("Koramangala", null))?.length ? "OK" : "ZERO_RESULTS")));
        return out;
      })(),
    );
  }
  if (gaKey) {
    jobs.push(
      check("geoapify-geocode", async () => ((await geoapifySearch("MG Road, Bengaluru 560001", null))?.length ? "OK" : "ZERO_RESULTS")),
      check("geoapify-reverse", async () => ((await geoapifyReverse(12.9756, 77.6066))?.length ? "OK" : "ZERO_RESULTS")),
      check("geoapify-autocomplete", async () => ((await geoapifyAutocomplete("Koramangala", null))?.length ? "OK" : "ZERO_RESULTS")),
    );
  }
  if (dKey) {
    jobs.push(check("delhivery-geocode", async () => ((await delhiveryGeocode("MG Road, Bengaluru 560001")) ? "OK" : "NO_MATCH")));
    if (full) {
      jobs.push(
        check("delhivery-reverse", async () => ((await delhiveryReverse(12.9756, 77.6066))?.results.length ? "OK" : "ZERO_RESULTS")),
        check("delhivery-autosuggest", async () => ((await delhiveryAutosuggest("Koramangala", null))?.length ? "OK" : "ZERO_RESULTS")),
      );
    }
  }
  if (mKey) {
    jobs.push(
      check("mappls-geocode", async () => {
        const r = await mapplsGeocode("MG Road, Bengaluru 560001", 1);
        if (!r?.length) return "NO_MATCH";
        // Coordinates matter: without them a Mappls match can't be placed on the map.
        return r[0].lat != null ? "OK" : "OK_BUT_NO_COORDINATES";
      }),
    );
  }
  if (key) {
    jobs.push(
      check("geocoding", async () => (await geocode("MG Road, Bengaluru")).status),
      check("reverse-geocoding", async () => (await reverseGeocode({ lat: 12.9756, lng: 77.6066 })).status),
      check("places-text-search", async () => ((await textSearch("Cubbon Park Bengaluru", null)).length ? "OK" : "ZERO_RESULTS")),
      check("places-autocomplete", async () => ((await autocomplete("Koramangala", crypto.randomUUID(), null)).length ? "OK" : "ZERO_RESULTS")),
    );
  }
  const checks = (await Promise.all(jobs)).flat();
  for (const c of checks) {
    if (c.status === "OK_BUT_NO_COORDINATES") {
      c.ok = false;
      c.hint = "Mappls answers, but its geocoding responses have no latitude/longitude for this key, so its matches can't be placed on the map. Ask Mappls API support (apisupport@mappls.com) to include coordinates.";
    }
  }
  return NextResponse.json({
    serverKey: keyHint(key),
    delhivery: dKey ? keyHint(dKey) : null,
    mappls: mKey ? keyHint(mKey) : null,
    geoapify: gaKey ? keyHint(gaKey) : null,
    ola: olKey ? keyHint(olKey) : null,
    locationiq: lqKey ? keyHint(lqKey) : null,
    tomtom: ttKey ? keyHint(ttKey) : null,
    opencage: ocKey ? keyHint(ocKey) : null,
    nominatim: nom,
    browserKeySet,
    fullDelhiveryCheck: full,
    checks,
    checkedAt: new Date().toISOString(),
  });
}
