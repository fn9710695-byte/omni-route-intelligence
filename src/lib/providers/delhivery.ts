import "server-only";
// Delhivery Maps geocoding (from Delhivery's published OpenAPI spec):
//   POST https://gateway-maps-pub-int.delhivery.com/geocode   Authorization: Bearer <token>
//   body { address, req_id } → { lat, lng, error_radius, metadata: { pincode } }
import { GoogleApiError, explainGoogleError } from "@/lib/google/errors";

const URL_GEOCODE = "https://gateway-maps-pub-int.delhivery.com/geocode";
const TIMEOUT_MS = 8000;

export function delhiveryKey(): string | null {
  return process.env.DELHIVERY_MAPS_API_KEY?.trim() || null;
}

export interface DelhiveryGeocode {
  lat: number;
  lng: number;
  errorRadiusM: number | null;
  pincode: string | null;
}

export async function delhiveryGeocode(address: string): Promise<DelhiveryGeocode | null> {
  const key = delhiveryKey();
  if (!key) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(URL_GEOCODE, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ address: address.slice(0, 500), req_id: crypto.randomUUID() }),
      signal: ctrl.signal,
      cache: "no-store",
    });
  } catch (e) {
    const status = (e as Error).name === "AbortError" ? "TIMEOUT" : "NETWORK_ERROR";
    throw new GoogleApiError("delhivery-geocode", status, (e as Error).message, null, explainGoogleError("delhivery-geocode", status));
  } finally {
    clearTimeout(t);
  }
  const text = await res.text();
  if (!res.ok) {
    const status = `HTTP_${res.status}`;
    throw new GoogleApiError("delhivery-geocode", status, text.slice(0, 200), res.status, explainGoogleError("delhivery-geocode", status, text));
  }
  const j = JSON.parse(text || "{}");
  if (typeof j.lat !== "number" || typeof j.lng !== "number") return null;
  return {
    lat: j.lat,
    lng: j.lng,
    errorRadiusM: typeof j.error_radius === "number" ? j.error_radius : null,
    pincode: j.metadata?.pincode ?? null,
  };
}
