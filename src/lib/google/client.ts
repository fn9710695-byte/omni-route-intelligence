import "server-only";
import type { LatLng } from "@/lib/geo/basics";
import { GoogleApiError, explainGoogleError, type GoogleApi } from "./errors";

// All Google Maps Platform calls made by the server. One key: GOOGLE_MAPS_API_KEY.
//   Geocoding API         GET  https://maps.googleapis.com/maps/api/geocode/json
//   Places API (New)      POST https://places.googleapis.com/v1/places:autocomplete
//                         POST https://places.googleapis.com/v1/places:searchText
//                         GET  https://places.googleapis.com/v1/places/{id}

const TIMEOUT_MS = 8000;

export function serverKey(): string | null {
  const k = process.env.GOOGLE_MAPS_API_KEY?.trim();
  return k ? k : null;
}

function requireKey(api: GoogleApi): string {
  const k = serverKey();
  if (!k) throw new GoogleApiError(api, "MISSING_KEY", "GOOGLE_MAPS_API_KEY is not configured", null, explainGoogleError(api, "MISSING_KEY"));
  return k;
}

async function call(api: GoogleApi, url: string, init: RequestInit = {}): Promise<{ http: number; body: any }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store" });
  } catch (e) {
    const timeout = (e as Error).name === "AbortError";
    const status = timeout ? "TIMEOUT" : "NETWORK_ERROR";
    throw new GoogleApiError(api, status, timeout ? `No response within ${TIMEOUT_MS / 1000} s` : (e as Error).message, null, explainGoogleError(api, status));
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text.slice(0, 300) };
  }
  return { http: res.status, body };
}

/* ------------------------------ Geocoding API ------------------------------ */

export interface GAddressComponent {
  long_name: string;
  short_name: string;
  types: string[];
}

export interface GGeocodeResult {
  formatted_address: string;
  place_id: string;
  types: string[];
  partial_match?: boolean;
  geometry: { location: LatLng; location_type: "ROOFTOP" | "RANGE_INTERPOLATED" | "GEOMETRIC_CENTER" | "APPROXIMATE" };
  address_components: GAddressComponent[];
}

export interface GeocodeOutcome {
  status: string; // OK | ZERO_RESULTS
  results: GGeocodeResult[];
}

async function geocodingRequest(api: "geocoding" | "reverse-geocoding", params: Record<string, string>): Promise<GeocodeOutcome> {
  const key = requireKey(api);
  const qs = new URLSearchParams({ ...params, key, language: "en" });
  const { http, body } = await call(api, `https://maps.googleapis.com/maps/api/geocode/json?${qs}`);
  const status: string = body?.status ?? `HTTP_${http}`;
  if (status === "OK" || status === "ZERO_RESULTS") return { status, results: body.results ?? [] };
  const message: string = body?.error_message ?? "";
  throw new GoogleApiError(api, status, message, http, explainGoogleError(api, status, message));
}

export function geocode(address: string, region = "in") {
  return geocodingRequest("geocoding", { address, region });
}

export function reverseGeocode(p: LatLng) {
  return geocodingRequest("reverse-geocoding", { latlng: `${p.lat},${p.lng}` });
}

/* ------------------------------ Places API (New) ------------------------------ */

export interface GPlace {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  types?: string[];
  addressComponents?: Array<{ longText: string; shortText: string; types: string[] }>;
}

const PLACE_FIELDS = "id,displayName,formattedAddress,location,types,addressComponents";

async function placesRequest(api: GoogleApi, url: string, init: RequestInit & { fieldMask: string }) {
  const key = requireKey(api);
  const { fieldMask, ...rest } = init;
  const { http, body } = await call(api, url, {
    ...rest,
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": fieldMask, ...(rest.headers ?? {}) },
  });
  if (http >= 200 && http < 300) return body ?? {};
  const err = body?.error ?? {};
  const status: string = err.status ?? `HTTP_${http}`;
  const reason: string = (err.details ?? []).map((d: any) => d?.reason).filter(Boolean).join(" ");
  const message: string = err.message ?? body?.raw ?? "";
  throw new GoogleApiError(api, status, [message, reason].filter(Boolean).join(" "), http, explainGoogleError(api, status, message, reason));
}

export interface Suggestion {
  placeId: string;
  main: string;
  secondary: string;
}

export async function autocomplete(input: string, sessionToken: string, bias: LatLng | null): Promise<Suggestion[]> {
  const body: Record<string, unknown> = { input, sessionToken, includedRegionCodes: ["in"], languageCode: "en" };
  if (bias) body.locationBias = { circle: { center: { latitude: bias.lat, longitude: bias.lng }, radius: 50000 } };
  const r = await placesRequest("places-autocomplete", "https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    body: JSON.stringify(body),
    fieldMask: "suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.text",
  });
  return (r.suggestions ?? [])
    .map((s: any) => s.placePrediction)
    .filter(Boolean)
    .map((p: any) => ({
      placeId: p.placeId,
      main: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
      secondary: p.structuredFormat?.secondaryText?.text ?? "",
    }));
}

export async function placeDetails(placeId: string, sessionToken?: string): Promise<GPlace> {
  if (!/^[A-Za-z0-9_-]{10,300}$/.test(placeId)) {
    throw new GoogleApiError("place-details", "INVALID_ARGUMENT", "Invalid place id", 400, explainGoogleError("place-details", "INVALID_ARGUMENT"));
  }
  const qs = sessionToken ? `?sessionToken=${encodeURIComponent(sessionToken)}&languageCode=en` : "?languageCode=en";
  return placesRequest("place-details", `https://places.googleapis.com/v1/places/${placeId}${qs}`, {
    method: "GET",
    fieldMask: PLACE_FIELDS,
  });
}

export async function textSearch(textQuery: string, bias: LatLng | null): Promise<GPlace[]> {
  const body: Record<string, unknown> = { textQuery, regionCode: "in", languageCode: "en", pageSize: 5 };
  if (bias) body.locationBias = { circle: { center: { latitude: bias.lat, longitude: bias.lng }, radius: 50000 } };
  const r = await placesRequest("places-text-search", "https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    body: JSON.stringify(body),
    fieldMask: PLACE_FIELDS.split(",").map((f) => `places.${f}`).join(","),
  });
  return r.places ?? [];
}

/** Expand a Google Maps short link (maps.app.goo.gl) to its full URL, which carries the pin. Google hosts only. */
export async function expandGoogleShortLink(link: string): Promise<string | null> {
  let current: URL;
  try {
    current = new URL(link);
  } catch {
    return null;
  }
  const allowed = (h: string) => h === "maps.app.goo.gl" || h === "goo.gl" || /(^|\.)google\.(com|co\.in)$/.test(h);
  for (let i = 0; i < 4; i++) {
    if (current.protocol !== "https:" || !allowed(current.hostname)) return null;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(current, { redirect: "manual", signal: ctrl.signal });
      res.body?.cancel().catch(() => {});
      const loc = res.headers.get("location");
      if (!loc) return i === 0 ? null : current.toString();
      current = new URL(loc, current);
      if (/(^|\.)google\.(com|co\.in)$/.test(current.hostname) && current.hostname !== "consent.google.com") {
        return decodeURIComponent(current.toString());
      }
      if (current.hostname === "consent.google.com") {
        const cont = current.searchParams.get("continue");
        return cont ? decodeURIComponent(cont) : null;
      }
    } catch {
      return null;
    } finally {
      clearTimeout(t);
    }
  }
  return null;
}
