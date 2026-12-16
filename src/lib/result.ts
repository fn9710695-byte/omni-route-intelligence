// One result shape for every source, so the dashboard shows the same fields
// whether the point came from Google or from the screenshot itself.

import type { LatLng } from "@/lib/geo/basics";
import { encodeDigipin } from "@/lib/geo/digipin";

export type ResultSource =
  | "screenshot_coordinates" // lat/lng printed in the screenshot
  | "screenshot_map_link" // pin inside a Google Maps link shown in the screenshot
  | "screenshot_plus_code" // Plus Code shown in the screenshot, decoded mathematically
  | "screenshot_digipin" // India Post DIGIPIN shown in the screenshot or typed, decoded mathematically
  | "delhivery"
  | "mappls"
  | "geoapify"
  | "ola_maps"
  | "locationiq"
  | "tomtom"
  | "opencage"
  | "nominatim"
  | "google_geocoding"
  | "google_places"
  | "manual_adjustment";

export const SOURCE_LABEL: Record<ResultSource, string> = {
  screenshot_coordinates: "Coordinates shown in the screenshot",
  screenshot_map_link: "Pin from a Google Maps link in the screenshot",
  screenshot_plus_code: "Plus Code shown in the screenshot",
  screenshot_digipin: "India Post DIGIPIN (decoded exactly)",
  delhivery: "Delhivery Maps Geocoding",
  mappls: "Mappls (MapmyIndia) Geocoding",
  geoapify: "Geoapify Geocoding (OpenStreetMap data)",
  ola_maps: "Ola Maps Geocoding",
  locationiq: "LocationIQ Geocoding (OpenStreetMap data)",
  tomtom: "TomTom Geocoding",
  opencage: "OpenCage Geocoding (open data)",
  nominatim: "OpenStreetMap Nominatim",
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
  /** India Post DIGIPIN of this point (about a 4 m × 4 m cell), or null outside India. */
  digipin: string | null;
}

/** Fill in the DIGIPIN for a result's point. */
export function withDigipin<T extends Omit<LocationResult, "digipin"> & { digipin?: string | null }>(r: T): LocationResult {
  return { ...r, digipin: encodeDigipin(r.location) } as LocationResult;
}

export const PRECISION_TEXT: Record<string, string> = {
  ROOFTOP: "Rooftop: Google matched the exact building",
  RANGE_INTERPOLATED: "Range interpolated: estimated between two points on the street",
  GEOMETRIC_CENTER: "Geometric centre: the centre of a road or area",
  APPROXIMATE: "Approximate: only the general area",
  PLACE: "Place listing: Google's pin for this business or place",
  SCREENSHOT: "As shown in the screenshot",
  DIGIPIN: "DIGIPIN cell, about 4 m × 4 m",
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
  return withDigipin({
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
  });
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
  return withDigipin({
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
  });
}

/** Delhivery reports its own error radius in metres; evidence follows it directly. */
export function fromDelhivery(d: import("@/lib/providers/delhivery").DelhiveryGeocode, query: string): LocationResult {
  const r = d.errorRadiusM;
  const evidence: Evidence = r != null && r <= 50 ? "strong" : r != null && r <= 250 ? "moderate" : "weak";
  const explanation = [
    `Delhivery Maps placed “${query}” ${r != null ? `with an error radius of ${Math.round(r)} m` : "without an error radius"}. Delhivery's geocoder is trained on its own delivery history.`,
  ];
  if (evidence !== "strong") explanation.push("That radius covers more than one building. Confirm or move the marker.");
  return withDigipin({
    source: "delhivery",
    location: { lat: d.lat, lng: d.lng },
    formattedAddress: null,
    name: null,
    placeId: null,
    resultType: r != null ? `ERROR_RADIUS_${Math.round(r)}M` : "NO_ERROR_RADIUS",
    precision: r != null ? `Within about ${Math.round(r)} m (Delhivery's error radius)` : "Unknown (no error radius returned)",
    types: [],
    addressComponents: d.pincode ? [{ long: d.pincode, short: d.pincode, types: ["postal_code"] }] : [],
    googleStatus: null,
    partialMatch: false,
    evidence,
    explanation,
  });
}

const MAPPLS_LEVEL_TEXT: Record<string, string> = {
  houseNumber: "House number: Mappls matched the exact house",
  houseName: "Building name: Mappls matched the building",
  poi: "Place: Mappls matched a named place",
  street: "Street: Mappls matched the road, not the house",
  subSubLocality: "Neighbourhood only",
  subLocality: "Area only",
  locality: "Locality only",
  village: "Village only",
  subDistrict: "Sub-district only",
  district: "District only",
  city: "City only",
  state: "State only",
  pincode: "Postal code area only",
};

/** Mappls gives a match level and a confidence score. Returns null if Mappls sent no coordinates. */
export function fromMappls(m: import("@/lib/providers/mappls").MapplsResult, query: string): LocationResult | null {
  if (m.lat == null || m.lng == null) return null;
  const level = m.geocodeLevel ?? "unknown";
  let evidence: Evidence = ["houseNumber", "houseName", "poi"].includes(level) ? "strong" : level === "street" ? "moderate" : "weak";
  const explanation = [
    `Mappls matched “${query}” at ${level} level${m.confidenceScore != null ? ` with confidence score ${m.confidenceScore}` : ""}${m.eLoc ? ` (Mappls eLoc ${m.eLoc})` : ""}.`,
  ];
  if (m.confidenceScore != null && m.confidenceScore < 0.5 && evidence !== "weak") {
    evidence = evidence === "strong" ? "moderate" : "weak";
    explanation.push("Mappls' confidence score is low, so treat this match with care.");
  }
  return withDigipin({
    source: "mappls",
    location: { lat: m.lat, lng: m.lng },
    formattedAddress: m.formattedAddress,
    name: null,
    placeId: m.eLoc,
    resultType: level.toUpperCase(),
    precision: MAPPLS_LEVEL_TEXT[level] ?? level,
    types: [],
    addressComponents: m.components,
    googleStatus: null,
    partialMatch: false,
    evidence,
    explanation,
  });
}

const GEOAPIFY_TYPE_TEXT: Record<string, string> = {
  building: "Building: Geoapify matched the building",
  amenity: "Place: Geoapify matched a named place",
  amenity_name: "Place: Geoapify matched a place by name",
  street: "Street: Geoapify matched the road, not the house",
  postcode: "Postal code area only",
  suburb: "Area only",
  district: "District only",
  city: "City only",
  county: "County only",
  state: "State only",
  country: "Country only",
  unknown: "Unknown match level",
};

/** Geoapify gives a result type, a match type and confidence values (0–1). */
export function fromGeoapify(g: import("@/lib/providers/geoapify").GeoapifyResult, query: string): LocationResult {
  const t = g.resultType;
  const conf = g.confidence ?? 0;
  let evidence: Evidence;
  if ((t === "building" || t === "amenity" || t === "amenity_name") && conf >= 0.8 && (g.confidenceBuilding ?? conf) >= 0.8) evidence = "strong";
  else if (t === "building" || t === "amenity" || t === "amenity_name" || (t === "street" && (g.confidenceStreet ?? conf) >= 0.8)) evidence = "moderate";
  else evidence = "weak";
  const explanation = [
    `Geoapify matched “${query}” as a ${t.replace("_", " ")}${g.matchType ? ` (${g.matchType.replaceAll("_", " ")})` : ""}${g.confidence != null ? ` with confidence ${g.confidence.toFixed(2)}` : ""}.`,
  ];
  if (evidence !== "strong") explanation.push("Geoapify uses OpenStreetMap data, which often lacks Indian house numbers. Confirm or move the marker.");
  return withDigipin({
    source: "geoapify",
    location: { lat: g.lat, lng: g.lon },
    formattedAddress: g.formatted,
    name: null,
    placeId: g.placeId,
    resultType: `${t.toUpperCase()}${g.matchType ? ` / ${g.matchType.toUpperCase()}` : ""}`,
    precision: GEOAPIFY_TYPE_TEXT[t] ?? t,
    types: [t],
    addressComponents: g.components,
    googleStatus: null,
    partialMatch: g.matchType != null && g.matchType !== "full_match" && g.matchType !== "match_by_building",
    evidence,
    explanation,
  });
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

/** Ola Maps answers in Google's shape; judge it the same way, but label it as Ola's. */
export function fromOla(r: import("@/lib/google/client").GGeocodeResult, query: string): LocationResult {
  const base = fromGeocoding(r, "OK", query);
  const lt = r.geometry.location_type;
  const explanation = [`Ola Maps returned location type ${lt} for “${query}”.`];
  if (base.evidence !== "strong") explanation.push("The point may be a street or area centre rather than a door. Confirm or move the marker.");
  return {
    ...base,
    source: "ola_maps",
    googleStatus: null,
    precision: (PRECISION_TEXT[lt] ?? lt).replace("Google matched", "Ola Maps matched"),
    explanation,
  };
}

const LOCATIONIQ_PLACE_CLASSES = new Set(["building", "amenity", "shop", "office", "tourism", "craft", "healthcare", "leisure"]);

/** LocationIQ uses OpenStreetMap data: never "strong", since Indian house numbers are sparse there. */
export function fromLocationIq(g: import("@/lib/providers/locationiq").LocationIqResult, query: string): LocationResult {
  const isPlace = g.hasHouseNumber || LOCATIONIQ_PLACE_CLASSES.has(g.osmClass) || g.osmType === "house";
  const evidence: Evidence = isPlace ? "moderate" : "weak";
  const explanation = [`LocationIQ matched “${query}” as ${g.osmClass}/${g.osmType}${g.hasHouseNumber ? ", including a house number" : ""}.`];
  explanation.push("LocationIQ uses OpenStreetMap data, which often lacks Indian house numbers. Confirm or move the marker.");
  return withDigipin({
    source: "locationiq",
    location: { lat: g.lat, lng: g.lon },
    formattedAddress: g.formatted,
    name: null,
    placeId: g.placeId ? `liq:${g.placeId}` : null,
    resultType: `${g.osmClass}/${g.osmType}`.toUpperCase(),
    precision: isPlace ? "Building or named place (OpenStreetMap)" : `Area or street: ${g.osmType.replace("_", " ")}`,
    types: [g.osmType],
    addressComponents: g.components,
    googleStatus: null,
    partialMatch: false,
    evidence,
    explanation,
  });
}

/** TomTom: a point address with a near-perfect text match counts as strong; streets and areas are weak. */
export function fromTomTom(g: import("@/lib/providers/tomtom").TomTomResult, query: string): LocationResult {
  const t = g.type;
  const score = g.matchScore ?? 0;
  const isDoor = t === "Point Address" || t === "POI";
  const evidence: Evidence = isDoor && score >= 0.9 ? "strong" : isDoor || (t === "Street" && score >= 0.9) ? "moderate" : "weak";
  const explanation = [`TomTom matched “${query}” as a ${t}${g.matchScore != null ? ` with match score ${g.matchScore.toFixed(2)}` : ""}.`];
  if (evidence !== "strong") explanation.push("This is not a matched door. Confirm or move the marker.");
  return withDigipin({
    source: "tomtom",
    location: { lat: g.lat, lng: g.lon },
    formattedAddress: g.formatted,
    name: t === "POI" ? g.main : null,
    placeId: g.id ? `tt:${g.id}` : null,
    resultType: t.toUpperCase().replace(/ /g, "_"),
    precision: t === "Point Address" ? "Point address: TomTom matched the building's address" : t === "POI" ? "Place: TomTom's point for this business or place" : `${t}: not a specific door`,
    types: [t],
    addressComponents: g.components,
    googleStatus: null,
    partialMatch: score > 0 && score < 0.8,
    evidence,
    explanation,
  });
}

/** OpenCage: open data; its confidence measures area size, so a house-level match is at most moderate. */
export function fromOpenCage(g: import("@/lib/providers/opencage").OpenCageResult, query: string): LocationResult {
  const isPlace = g.hasHouseNumber || g.type === "building";
  const evidence: Evidence = isPlace ? "moderate" : "weak";
  return withDigipin({
    source: "opencage",
    location: { lat: g.lat, lng: g.lon },
    formattedAddress: g.formatted,
    name: null,
    placeId: null,
    resultType: g.type.toUpperCase(),
    precision: isPlace ? "Building or house number (open data)" : `Area or street: ${g.type.replace("_", " ")}`,
    types: [g.type],
    addressComponents: g.components,
    googleStatus: null,
    partialMatch: false,
    evidence,
    explanation: [
      `OpenCage matched “${query}” as ${g.type.replace("_", " ")}${g.confidence != null ? ` (confidence ${g.confidence}/10, which describes how small the matched area is, not whether it's right)` : ""}.`,
      "OpenCage uses open data, which often lacks Indian house numbers. Confirm or move the marker.",
    ],
  });
}

/** Nominatim: same OpenStreetMap data and shape as LocationIQ; labelled separately. */
export function fromNominatim(g: import("@/lib/providers/locationiq").LocationIqResult, query: string): LocationResult {
  const r = fromLocationIq(g, query);
  return {
    ...r,
    source: "nominatim",
    placeId: g.placeId ? `osm:${g.placeId}` : null,
    explanation: [`OpenStreetMap Nominatim matched “${query}” as ${g.osmClass}/${g.osmType}. It was asked only because no other service found a match.`, r.explanation[1]],
  };
}
