// One result shape for every source, so the dashboard shows the same fields
// whether the point came from Google or from the screenshot itself.

import type { LatLng } from "@/lib/geo/basics";

export type ResultSource =
  | "screenshot_coordinates" // lat/lng printed in the screenshot
  | "screenshot_map_link" // pin inside a Google Maps link shown in the screenshot
  | "screenshot_plus_code" // Plus Code shown in the screenshot, decoded mathematically
  | "google_geocoding"
  | "google_places"
  | "manual_adjustment";

export const SOURCE_LABEL: Record<ResultSource, string> = {
  screenshot_coordinates: "Coordinates shown in the screenshot",
  screenshot_map_link: "Pin from a Google Maps link in the screenshot",
  screenshot_plus_code: "Plus Code shown in the screenshot",
  google_geocoding: "Google Maps Geocoding API",
  google_places: "Google Maps Places API",
  manual_adjustment: "Manually adjusted on the map (unverified)",
};

export type Evidence = "strong" | "moderate" | "weak";

export interface AddressComponent {
  long: string;
  short: string;
  types: string[];
}

export interface LocationResult {
  source: ResultSource;
  location: LatLng;
  formattedAddress: string | null;
  name: string | null;
  placeId: string | null;
  /** Geocoding location_type (ROOFTOP, RANGE_INTERPOLATED, GEOMETRIC_CENTER, APPROXIMATE), or PLACE / SCREENSHOT / MANUAL. */
  resultType: string;
  precision: string;
  types: string[];
  addressComponents: AddressComponent[];
  /** Status Google returned for the call that produced this result, or null when Google wasn't asked. */
  googleStatus: string | null;
  partialMatch: boolean;
  evidence: Evidence;
  explanation: string[];
  /** For screenshot sources: the exact text the coordinates were read from. */
  readFrom?: string;
}

export const PRECISION_TEXT: Record<string, string> = {
  ROOFTOP: "Rooftop: Google matched the exact building",
  RANGE_INTERPOLATED: "Range interpolated: estimated between two points on the street",
  GEOMETRIC_CENTER: "Geometric centre: the centre of a road or area",
  APPROXIMATE: "Approximate: only the general area",
  PLACE: "Place listing: Google's pin for this business or place",
  SCREENSHOT: "As shown in the screenshot",
  MANUAL: "Set by hand on the map",
};

export function fromGeocoding(r: import("@/lib/google/client").GGeocodeResult, status: string, query: string): LocationResult {
  const lt = r.geometry.location_type;
  const explanation: string[] = [`Google Geocoding returned location type ${lt} for “${query}”.`];
  let evidence: Evidence = lt === "ROOFTOP" ? "strong" : lt === "RANGE_INTERPOLATED" ? "moderate" : "weak";
  if (r.partial_match) {
    explanation.push("Google marked this as a partial match: it did not match every part of the query, so check the address.");
    evidence = "weak";
  }
  if (lt === "GEOMETRIC_CENTER" || lt === "APPROXIMATE") {
    explanation.push("The point is a centre or approximate position, not a specific door. Confirm or move the marker.");
  }
  return {
    source: "google_geocoding",
    location: r.geometry.location,
    formattedAddress: r.formatted_address,
    name: null,
    placeId: r.place_id,
    resultType: lt,
    precision: PRECISION_TEXT[lt] ?? lt,
    types: r.types ?? [],
    addressComponents: (r.address_components ?? []).map((c) => ({ long: c.long_name, short: c.short_name, types: c.types })),
    googleStatus: status,
    partialMatch: !!r.partial_match,
    evidence,
    explanation,
  };
}

export function fromPlace(p: import("@/lib/google/client").GPlace, how: string, nameMatched: boolean | null): LocationResult | null {
  if (!p.location) return null;
  const name = p.displayName?.text ?? null;
  const explanation = [`${how} returned Google's listed pin for “${name ?? p.formattedAddress ?? p.id}”.`];
  let evidence: Evidence = "moderate";
  if (nameMatched === true) {
    explanation.push("The place name matches the name in your search.");
    evidence = "strong";
  } else if (nameMatched === false) {
    explanation.push("The place name does not clearly match your search. Check it is the right place.");
    evidence = "weak";
  }
  return {
    source: "google_places",
    location: { lat: p.location.latitude, lng: p.location.longitude },
    formattedAddress: p.formattedAddress ?? null,
    name,
    placeId: p.id,
    resultType: "PLACE",
    precision: PRECISION_TEXT.PLACE,
    types: p.types ?? [],
    addressComponents: (p.addressComponents ?? []).map((c) => ({ long: c.longText, short: c.shortText, types: c.types })),
    googleStatus: "OK",
    partialMatch: false,
    evidence,
    explanation,
  };
}

/** Rough check that a Google place name appears in what the user typed or the screenshot showed. */
export function nameAppearsIn(name: string | null | undefined, text: string): boolean {
  if (!name) return false;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  const words = norm(name).split(" ").filter((w) => w.length > 2 && !["the", "and", "pvt", "ltd", "private", "limited"].includes(w));
  if (!words.length) return false;
  const hay = norm(text);
  const hits = words.filter((w) => hay.includes(w)).length;
  return hits / words.length >= 0.6;
}
