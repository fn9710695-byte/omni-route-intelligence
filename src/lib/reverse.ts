import "server-only";
import type { GGeocodeResult } from "@/lib/google/client";
import { reverseGeocode, serverKey } from "@/lib/google/client";
import type { GeoapifyResult } from "@/lib/providers/geoapify";
import { geoapifyKey, geoapifyReverse } from "@/lib/providers/geoapify";
import { delhiveryKey, delhiveryReverse } from "@/lib/providers/delhivery";
import type { LocationIqResult } from "@/lib/providers/locationiq";
import { locationiqKey, locationiqReverse } from "@/lib/providers/locationiq";
import { nominatimEnabled, nominatimReverse } from "@/lib/providers/nominatim";
import { olaKey, olaReverse } from "@/lib/providers/olamaps";
import { opencageKey, opencageReverse } from "@/lib/providers/opencage";
import { tomtomKey, tomtomReverse } from "@/lib/providers/tomtom";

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
 * Address services for a point, in order: Delhivery, Ola Maps, Geoapify, TomTom, LocationIQ, OpenCage,
 * Nominatim (only if switched on; tried after the keyed services), then Google.
 * Only configured ones are listed. Each returns Google-shaped results.
 */
export function reverseChain(lat: number, lng: number): Array<[string, () => Promise<Rev>]> {
  const tries: Array<[string, () => Promise<Rev>]> = [];
  if (delhiveryKey()) tries.push(["Delhivery", () => delhiveryReverse(lat, lng)]);
  if (olaKey()) tries.push(["Ola Maps", () => olaReverse(lat, lng)]);
  if (geoapifyKey()) tries.push(["Geoapify", async () => geoapifyAsGoogle(await geoapifyReverse(lat, lng))]);
  if (tomtomKey()) tries.push(["TomTom", async () => osmAsGoogle((await tomtomReverse(lat, lng))?.map((g) => ({ ...g, placeId: g.id })) ?? null)]);
  if (locationiqKey()) tries.push(["LocationIQ", async () => locationiqAsGoogle(await locationiqReverse(lat, lng))]);
  if (opencageKey()) tries.push(["OpenCage", async () => osmAsGoogle((await opencageReverse(lat, lng))?.map((g) => ({ ...g, placeId: null })) ?? null)]);
  if (nominatimEnabled()) tries.push(["OpenStreetMap Nominatim", async () => locationiqAsGoogle(await nominatimReverse(lat, lng))]);
  if (serverKey()) tries.push(["Google", () => reverseGeocode({ lat, lng })]);
  return tries;
}
