import "server-only";
import type { GGeocodeResult } from "@/lib/google/client";
import { reverseGeocode, serverKey } from "@/lib/google/client";
import type { GeoapifyResult } from "@/lib/providers/geoapify";
import { geoapifyKey, geoapifyReverse } from "@/lib/providers/geoapify";
import { delhiveryKey, delhiveryReverse } from "@/lib/providers/delhivery";
import type { LocationIqResult } from "@/lib/providers/locationiq";
import { locationiqKey, locationiqReverse } from "@/lib/providers/locationiq";
import { olaKey, olaReverse } from "@/lib/providers/olamaps";

type Rev = { status: string; results: GGeocodeResult[] } | null;

function osmAsGoogle(list: Array<{ formatted: string | null; placeId: string | null; type: string; lat: number; lon: number; components: GeoapifyResult["components"] }> | null): Rev {
  if (!list) return null;
  const results = list
    .filter((g) => g.formatted)
    .map((g) => ({
      formatted_address: g.formatted!,
      place_id: g.placeId ?? "",
      types: [g.type],
      geometry: { location: { lat: g.lat, lng: g.lon }, location_type: "APPROXIMATE" as const },
      address_components: g.components.map((c) => ({ long_name: c.long, short_name: c.short, types: c.types })),
    }));
  return { status: results.length ? "OK" : "ZERO_RESULTS", results };
}

export const geoapifyAsGoogle = (list: GeoapifyResult[] | null) => osmAsGoogle(list && list.map((g) => ({ ...g, type: g.resultType })));
export const locationiqAsGoogle = (list: LocationIqResult[] | null) => osmAsGoogle(list && list.map((g) => ({ ...g, type: g.osmType })));

/**
 * Address services for a point, in order: Delhivery, Ola Maps, Geoapify, LocationIQ, then Google.
 * Only configured ones are listed. Each returns Google-shaped results.
 */
export function reverseChain(lat: number, lng: number): Array<[string, () => Promise<Rev>]> {
  const tries: Array<[string, () => Promise<Rev>]> = [];
  if (delhiveryKey()) tries.push(["Delhivery", () => delhiveryReverse(lat, lng)]);
  if (olaKey()) tries.push(["Ola Maps", () => olaReverse(lat, lng)]);
  if (geoapifyKey()) tries.push(["Geoapify", async () => geoapifyAsGoogle(await geoapifyReverse(lat, lng))]);
  if (locationiqKey()) tries.push(["LocationIQ", async () => locationiqAsGoogle(await locationiqReverse(lat, lng))]);
  if (serverKey()) tries.push(["Google", () => reverseGeocode({ lat, lng })]);
  return tries;
}
