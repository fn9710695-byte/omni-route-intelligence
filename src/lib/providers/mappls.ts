import "server-only";
// Mappls (MapmyIndia) geocoding, per developer.mappls.com:
//   GET https://search.mappls.com/search/address/geocode?address=…&itemCount=…&access_token=<static key>
//   → { copResults: {…} | [{…}] } with houseNumber, houseName, poi, street, subSubLocality, subLocality,
//     locality, village, subDistrict, district, city, state, pincode, formattedAddress, eLoc,
//     geocodeLevel, confidenceScore.
// The REST docs' sample lists no latitude/longitude, while Mappls' SDK docs show latitude/longitude
// on geocode results. So coordinates are read when present; when absent, the result says so
// (it is never placed on the map from a guess).
import { GoogleApiError, explainGoogleError } from "@/lib/google/errors";

const URL_GEOCODE = "https://search.mappls.com/search/address/geocode";
const TIMEOUT_MS = 8000;

export function mapplsKey(): string | null {
  return process.env.MAPPLS_ACCESS_TOKEN?.trim() || null;
}

export interface MapplsResult {
  formattedAddress: string | null;
  eLoc: string | null;
  geocodeLevel: string | null;
  confidenceScore: number | null;
  lat: number | null;
  lng: number | null;
  components: Array<{ long: string; short: string; types: string[] }>;
}

const COMPONENT_FIELDS: Array<[string, string]> = [
  ["houseNumber", "house_number"],
  ["houseName", "house_name"],
  ["poi", "point_of_interest"],
  ["street", "street"],
  ["subSubLocality", "sub_sub_locality"],
  ["subLocality", "sub_locality"],
  ["locality", "locality"],
  ["village", "village"],
  ["subDistrict", "sub_district"],
  ["district", "district"],
  ["city", "city"],
  ["state", "state"],
  ["pincode", "postal_code"],
];

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

export function normalizeMappls(r: Record<string, unknown>): MapplsResult {
  return {
    formattedAddress: (r.formattedAddress as string) || null,
    eLoc: ((r.eLoc ?? r.eloc) as string) || null,
    geocodeLevel: (r.geocodeLevel as string) || null,
    confidenceScore: num(r.confidenceScore),
    lat: num(r.latitude ?? r.lat),
    lng: num(r.longitude ?? r.lng),
    components: COMPONENT_FIELDS.flatMap(([k, type]) => {
      // The docs spell this field both subSubLocality and subsubLocality.
      const v = r[k] ?? (k === "subSubLocality" ? r.subsubLocality : undefined);
      return typeof v === "string" && v.trim() ? [{ long: v.trim(), short: v.trim(), types: [type] }] : [];
    }),
  };
}

export async function mapplsGeocode(address: string, itemCount = 3): Promise<MapplsResult[] | null> {
  const key = mapplsKey();
  if (!key) return null;
  const qs = new URLSearchParams({ address: address.slice(0, 500), itemCount: String(itemCount), access_token: key });
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${URL_GEOCODE}?${qs}`, { signal: ctrl.signal, cache: "no-store" });
  } catch (e) {
    const status = (e as Error).name === "AbortError" ? "TIMEOUT" : "NETWORK_ERROR";
    throw new GoogleApiError("mappls-geocode", status, (e as Error).message, null, explainGoogleError("mappls-geocode", status));
  } finally {
    clearTimeout(t);
  }
  if (res.status === 204) return [];
  const text = await res.text();
  if (!res.ok) {
    const status = `HTTP_${res.status}`;
    // Never echo the URL: it carries the access token.
    throw new GoogleApiError("mappls-geocode", status, text.slice(0, 200), res.status, explainGoogleError("mappls-geocode", status, text));
  }
  const j = JSON.parse(text || "{}");
  const raw = j.copResults;
  const list: Record<string, unknown>[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list.map(normalizeMappls);
}
