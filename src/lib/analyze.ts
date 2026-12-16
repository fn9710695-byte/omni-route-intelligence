import "server-only";
import { haversineM, type LatLng } from "@/lib/geo/basics";
import { parseCoordinates, type ParsedCoordinate } from "@/lib/geo/coords";
import * as plus from "@/lib/geo/pluscode";
import { buildQueries, extractFromText, type Extracted } from "@/lib/extract";
import { GoogleApiError } from "@/lib/google/errors";
import { expandGoogleShortLink, geocode, reverseGeocode, textSearch } from "@/lib/google/client";
import { fromGeocoding, fromPlace, nameAppearsIn, PRECISION_TEXT, type LocationResult } from "@/lib/result";

export interface Analysis {
  ocrText: string;
  extracted: Extracted;
  queries: string[];
  primary: LocationResult | null;
  alternatives: LocationResult[];
  /** What happened, in order, in plain words. */
  steps: string[];
  warnings: string[];
  googleErrors: ReturnType<GoogleApiError["toJSON"]>[];
}

const FORMAT_TEXT: Record<ParsedCoordinate["format"], string> = {
  decimal: "latitude/longitude numbers",
  dms: "degrees/minutes/seconds",
  maps_url_pin: "the pin inside a Google Maps link",
  maps_url_query: "a map link with coordinates",
  maps_url_viewport: "the map centre in a Google Maps link (not necessarily the pin)",
  plus_code: "a Plus Code",
};

export async function analyzeText(ocrText: string, bias: LatLng | null): Promise<Analysis> {
  const steps: string[] = [];
  const warnings: string[] = [];
  const googleErrors: Analysis["googleErrors"] = [];
  const extracted = extractFromText(ocrText);
  const noteErr = (e: unknown) => {
    if (e instanceof GoogleApiError) googleErrors.push(e.toJSON());
    else throw e;
  };

  // 1) Expand any short Google Maps links; their full form carries the pin.
  let coords = [...extracted.coordinates];
  for (const link of extracted.shortMapLinks.slice(0, 2)) {
    const full = await expandGoogleShortLink(link).catch(() => null);
    if (full) {
      const found = parseCoordinates(full);
      steps.push(found.length ? `Opened the short link ${link} and found coordinates in it.` : `Opened the short link ${link}, but it had no coordinates.`);
      coords.push(...found);
    } else steps.push(`Couldn't open the short link ${link}.`);
  }
  coords = coords.filter((c) => c.format !== "plus_code" || plus.isFullCode(c.sourceText));

  // 2) Coordinates shown in the screenshot.
  if (coords.length) {
    const best = coords[0];
    const source = best.format.startsWith("maps_url") ? "screenshot_map_link" : best.format === "plus_code" ? "screenshot_plus_code" : "screenshot_coordinates";
    const explanation = [`Read from ${FORMAT_TEXT[best.format]} visible in the screenshot: “${best.sourceText}”. Google was not used to find this point.`];
    let evidence: LocationResult["evidence"] = "strong";
    if (best.format === "maps_url_viewport") {
      evidence = "moderate";
      explanation.push("This is where the map was centred, which may not be the pin. Confirm it on the map.");
    }
    if (best.roundingErrorM > 30) {
      evidence = best.roundingErrorM > 200 ? "weak" : "moderate";
      explanation.push(`The numbers shown are rounded, so the point can be off by about ${best.roundingErrorM} m.`);
    }
    if (/gps|lat\s*-?\d/i.test(ocrText) && best.format === "decimal") {
      explanation.push("If this is a GPS camera photo, the coordinates mark where the photo was taken.");
    }
    const others = coords.slice(1).filter((c) => haversineM(c.location, best.location) > 30);
    if (others.length) warnings.push(`The screenshot shows ${others.length + 1} different coordinate sets. Check which one is right.`);

    let rev: Awaited<ReturnType<typeof reverseGeocode>> | null = null;
    try {
      rev = await reverseGeocode(best.location);
      steps.push(`Asked Google for the address at these coordinates (status ${rev.status}).`);
    } catch (e) {
      noteErr(e);
      steps.push("Couldn't get the address for these coordinates from Google.");
    }
    const top = rev?.results[0];
    if (top && extracted.postalCodes.length) {
      const pin = top.address_components.find((c) => c.types.includes("postal_code"))?.long_name;
      if (pin && !extracted.postalCodes.includes(pin)) {
        warnings.push(`The screenshot mentions postal code ${extracted.postalCodes.join(", ")}, but the coordinates are in ${pin}.`);
        evidence = evidence === "strong" ? "moderate" : evidence;
      }
    }
    const primary: LocationResult = {
      source,
      location: best.location,
      formattedAddress: top?.formatted_address ?? null,
      name: null,
      placeId: top?.place_id ?? null,
      resultType: "SCREENSHOT",
      precision: PRECISION_TEXT.SCREENSHOT,
      types: top?.types ?? [],
      addressComponents: (top?.address_components ?? []).map((c) => ({ long: c.long_name, short: c.short_name, types: c.types })),
      googleStatus: rev?.status ?? null,
      partialMatch: false,
      evidence,
      explanation: top ? [...explanation, "The address shown is Google's nearest address to these coordinates."] : explanation,
      readFrom: best.sourceText,
    };
    return { ocrText, extracted, queries: [], primary, alternatives: [], steps: [`Found ${FORMAT_TEXT[best.format]} in the screenshot.`, ...steps], warnings, googleErrors };
  }

  // 3) Short Plus Code + a town name: decode against the town's location.
  if (extracted.plusCodes.short.length && extracted.addressLines.length) {
    const code = extracted.plusCodes.short[0];
    const town = extracted.addressLines.at(-1)!;
    try {
      const ref = await geocode(town);
      const refLoc = ref.results[0]?.geometry.location;
      if (refLoc) {
        const full = plus.recoverNearest(code, refLoc);
        const d = plus.decode(full);
        steps.push(`Decoded the Plus Code ${code} using the location of “${town}” from Google.`);
        return {
          ocrText,
          extracted,
          queries: [],
          primary: {
            source: "screenshot_plus_code",
            location: d.center,
            formattedAddress: null,
            name: null,
            placeId: null,
            resultType: "SCREENSHOT",
            precision: PRECISION_TEXT.SCREENSHOT,
            types: [],
            addressComponents: [],
            googleStatus: ref.status,
            partialMatch: false,
            evidence: "strong",
            explanation: [
              `Decoded from the Plus Code ${code} shown in the screenshot (full code ${full}). The code covers an area about ${Math.round(d.halfCellM * 2)} m across.`,
              `Google was used only to locate “${town}”, which a short Plus Code needs.`,
            ],
            readFrom: code,
          },
          alternatives: [],
          steps,
          warnings,
          googleErrors,
        };
      }
    } catch (e) {
      noteErr(e);
    }
  }

  // 4) Address, place name or landmark text: search Google.
  const queries = buildQueries(extracted);
  if (!queries.length) {
    if (extracted.looksLikeMapScreen) {
      warnings.push(
        "This looks like a map or location screen, but it shows no address, coordinates or link. The exact pin position can't be read from the picture. Search the address by hand, or ask the sender for a location link.",
      );
    }
    return { ocrText, extracted, queries, primary: null, alternatives: [], steps: ["No address, coordinates, link or place name could be read."], warnings, googleErrors };
  }

  const candidates: LocationResult[] = [];
  const q0 = queries[0];
  const [placesR, geoR] = await Promise.allSettled([textSearch(q0, bias), geocode(q0)]);
  if (placesR.status === "fulfilled") {
    steps.push(`Google Places search for “${q0}” returned ${placesR.value.length} result(s).`);
    for (const p of placesR.value.slice(0, 3)) {
      const matched = extracted.placeName ? nameAppearsIn(p.displayName?.text, extracted.placeName) : null;
      const r = fromPlace(p, "Google Places text search", matched);
      if (r) candidates.push(r);
    }
  } else noteErr(placesR.reason);
  if (geoR.status === "fulfilled") {
    steps.push(`Google Geocoding for “${q0}” returned ${geoR.value.status}.`);
    for (const g of geoR.value.results.slice(0, 3)) candidates.push(fromGeocoding(g, geoR.value.status, q0));
  } else noteErr(geoR.reason);

  // If the first query found nothing, try the next one with Geocoding only (keeps calls low).
  if (!candidates.length && queries[1]) {
    try {
      const g = await geocode(queries[1]);
      steps.push(`Google Geocoding for “${queries[1]}” returned ${g.status}.`);
      for (const r of g.results.slice(0, 3)) candidates.push(fromGeocoding(r, g.status, queries[1]));
    } catch (e) {
      noteErr(e);
    }
  }

  const ranked = rankCandidates(candidates, extracted.placeName);
  const primary = ranked[0] ?? null;
  if (primary && extracted.looksLikeMapScreen && !extracted.addressLines.length) {
    primary.evidence = "weak";
    primary.explanation.push("The screenshot is a map with a pin; this result comes from the text around it, not the pin's exact position. Confirm on the map.");
  }
  if (primary) primary.explanation.unshift("Found by searching Google with text read from the screenshot.");
  return { ocrText, extracted, queries, primary, alternatives: ranked.slice(1, 5), steps, warnings, googleErrors };
}

/**
 * Order candidates by evidence. No averaging and no "agreement = accuracy" logic:
 * each candidate is judged on its own Google result type and name match.
 */
export function rankCandidates(cands: LocationResult[], placeName: string | null): LocationResult[] {
  const score = (r: LocationResult) => {
    if (r.source === "google_places" && placeName && r.evidence === "strong") return 0; // named business match
    if (r.resultType === "ROOFTOP" && !r.partialMatch) return 1;
    if (r.source === "google_places" && r.evidence !== "weak") return 2;
    if (r.resultType === "RANGE_INTERPOLATED" && !r.partialMatch) return 3;
    if (r.resultType === "ROOFTOP") return 4;
    if (r.resultType === "GEOMETRIC_CENTER") return 5;
    if (r.source === "google_places") return 6;
    return 7;
  };
  const sorted = [...cands].sort((a, b) => score(a) - score(b));
  // Drop near-duplicates (same place id, or within 15 m), keeping the better-ranked one.
  const out: LocationResult[] = [];
  for (const c of sorted) {
    if (out.some((o) => (o.placeId && o.placeId === c.placeId) || haversineM(o.location, c.location) < 15)) continue;
    out.push(c);
  }
  return out;
}
