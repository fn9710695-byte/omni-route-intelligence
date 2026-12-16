import "server-only";
// Delhivery Maps (from Delhivery's published OpenAPI spec), Authorization: Bearer <token>:
//   POST /geocode  { address, req_id }  → { lat, lng, error_radius, metadata: { pincode } }
//   POST /rvg      { lat, lng, req_id } → { status, data: { status, results: [Google-style results] } }
//   GET  /search?query=&lat=&lng=       → [{ entity_id, entity_name, display_text, lat, long, entity_type, score }]
import { GoogleApiError, explainGoogleError, type GoogleApi } from "@/lib/google/errors";
import type { GAddressComponent, GGeocodeResult } from "@/lib/google/client";

const BASE = "https://gateway-maps-pub-int.delhivery.com";
const URL_GEOCODE = `${BASE}/geocode`;
const TIMEOUT_MS = 8000;

/**
 * The token as stored in the environment, cleaned of common paste mistakes:
 * a leading "Bearer ", surrounding quotes, spaces or line breaks.
 */
export function delhiveryKey(): string | null {
  const raw = process.env.DELHIVERY_MAPS_API_KEY ?? "";
  const k = raw.trim().replace(/^["']|["']$/g, "").replace(/^bearer\s+/i, "").replace(/\s+/g, "");
  return k || null;
}

async function delhiveryFetch(api: GoogleApi, url: string, init: RequestInit): Promise<string> {
  const key = delhiveryKey()!;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${key}` }, signal: ctrl.signal, cache: "no-store" });
  } catch (e) {
    const status = (e as Error).name === "AbortError" ? "TIMEOUT" : "NETWORK_ERROR";
    throw new GoogleApiError(api, status, (e as Error).message, null, explainGoogleError(api, status));
  } finally {
    clearTimeout(t);
  }
  const text = await res.text();
  if (!res.ok) {
    const status = `HTTP_${res.status}`;
    throw new GoogleApiError(api, status, text.slice(0, 200), res.status, explainGoogleError(api, status, text));
  }
  return text;
}

/** Delhivery's reverse geocoder returns Google-format results. */
export async function delhiveryReverse(lat: number, lng: number): Promise<{ status: string; results: GGeocodeResult[] } | null> {
  if (!delhiveryKey()) return null;
  const text = await delhiveryFetch("delhivery-reverse", `${BASE}/rvg`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lat, lng, req_id: crypto.randomUUID() }),
  });
  const j = JSON.parse(text || "{}");
  const results: GGeocodeResult[] = (j.data?.results ?? [])
    .filter((r: any) => r?.formatted_address && r?.geometry?.location)
    .map((r: any) => ({
      formatted_address: r.formatted_address,
      place_id: "",
      types: r.types ?? [],
      geometry: { location: r.geometry.location, location_type: r.geometry.location_type ?? "APPROXIMATE" },
      address_components: (r.address_components ?? []) as GAddressComponent[],
    }));
  return { status: j.data?.status ?? (results.length ? "OK" : "ZERO_RESULTS"), results };
}

export interface DelhiverySuggestion {
  id: string;
  main: string;
  secondary: string;
  location: { lat: number; lng: number } | null;
  type: string;
}

export async function delhiveryAutosuggest(query: string, bias: { lat: number; lng: number } | null): Promise<DelhiverySuggestion[] | null> {
  if (!delhiveryKey()) return null;
  const qs = new URLSearchParams({ query });
  if (bias) {
    qs.set("lat", String(bias.lat));
    qs.set("lng", String(bias.lng));
  }
  const text = await delhiveryFetch("delhivery-autosuggest", `${BASE}/search?${qs}`, { method: "GET" });
  const list = JSON.parse(text || "[]");
  return (Array.isArray(list) ? list : []).slice(0, 8).map((i: any) => {
    const [first, ...rest] = String(i.display_text ?? "").split(",");
    return {
      id: String(i.entity_id ?? i.display_text),
      main: i.entity_name || first.trim(),
      secondary: rest.join(",").trim(),
      location: typeof i.lat === "number" && typeof i.long === "number" ? { lat: i.lat, lng: i.long } : null,
      type: i.entity_type ?? "",
    };
  });
}

export interface DelhiveryGeocode {
  lat: number;
  lng: number;
  errorRadiusM: number | null;
  pincode: string | null;
}

export async function delhiveryGeocode(address: string): Promise<DelhiveryGeocode | null> {
  if (!delhiveryKey()) return null;
  const text = await delhiveryFetch("delhivery-geocode", URL_GEOCODE, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address: address.slice(0, 500), req_id: crypto.randomUUID() }),
  });
  const j = JSON.parse(text || "{}");
  if (typeof j.lat !== "number" || typeof j.lng !== "number") return null;
  return {
    lat: j.lat,
    lng: j.lng,
    errorRadiusM: typeof j.error_radius === "number" ? j.error_radius : null,
    pincode: j.metadata?.pincode ?? null,
  };
}
