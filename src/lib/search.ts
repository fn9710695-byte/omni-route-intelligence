import "server-only";
import { haversineM, type LatLng } from "@/lib/geo/basics";
import { geocode, serverKey, textSearch } from "@/lib/google/client";
import { GoogleApiError } from "@/lib/google/errors";
import { delhiveryGeocode, delhiveryKey } from "@/lib/providers/delhivery";
import { geoapifyKey, geoapifySearch } from "@/lib/providers/geoapify";
import { locationiqKey, locationiqSearch } from "@/lib/providers/locationiq";
import { mapplsGeocode, mapplsKey } from "@/lib/providers/mappls";
import { nominatimEnabled, nominatimSearch } from "@/lib/providers/nominatim";
import { olaGeocode, olaKey } from "@/lib/providers/olamaps";
import { opencageGeocode, opencageKey } from "@/lib/providers/opencage";
import { tomtomGeocode, tomtomKey } from "@/lib/providers/tomtom";
import {
  fromDelhivery,
  fromGeoapify,
  fromGeocoding,
  fromLocationIq,
  fromMappls,
  fromNominatim,
  fromOla,
  fromOpenCage,
  fromPlace,
  fromTomTom,
  nameAppearsIn,
  type LocationResult,
} from "@/lib/result";

export type ApiErr = ReturnType<GoogleApiError["toJSON"]>;

export interface SearchOutcome {
  candidates: LocationResult[];
  errors: ApiErr[];
  /** Plain-language notes, e.g. a Mappls match that came without coordinates. */
  notes: string[];
  steps: string[];
  /** Which services were asked. */
  asked: string[];
}

export function configuredServices() {
  return {
    delhivery: !!delhiveryKey(),
    ola: !!olaKey(),
    geoapify: !!geoapifyKey(),
    locationiq: !!locationiqKey(),
    tomtom: !!tomtomKey(),
    opencage: !!opencageKey(),
    nominatim: nominatimEnabled(),
    mappls: !!mapplsKey(),
    google: !!serverKey(),
  };
}

/**
 * Ask every configured service in parallel: Delhivery and Mappls first (India specialists),
 * Google Geocoding and Places as backup. Every answer is kept separately with its own
 * evidence. Nothing is averaged, and agreement is never treated as proof.
 */
export async function searchAll(query: string, bias: LatLng | null, placeName: string | null): Promise<SearchOutcome> {
  const svc = configuredServices();
  const errors: ApiErr[] = [];
  const notes: string[] = [];
  const steps: string[] = [];
  const candidates: LocationResult[] = [];
  const asked: string[] = [];
  const keep = (e: unknown) => {
    if (e instanceof GoogleApiError) errors.push(e.toJSON());
    else throw e;
  };

  const jobs: Array<Promise<void>> = [];
  if (svc.delhivery) {
    asked.push("Delhivery");
    jobs.push(
      delhiveryGeocode(query).then(
        (d) => {
          steps.push(d ? `Delhivery placed it${d.errorRadiusM != null ? ` (error radius ${Math.round(d.errorRadiusM)} m)` : ""}.` : "Delhivery found no match.");
          if (d) candidates.push(fromDelhivery(d, query));
        },
        keep,
      ),
    );
  }
  if (svc.ola) {
    asked.push("Ola Maps");
    jobs.push(
      olaGeocode(query, bias).then(
        (list) => {
          const rs = list ?? [];
          steps.push(`Ola Maps returned ${rs.length} match(es).`);
          for (const r of rs) candidates.push(fromOla(r, query));
        },
        keep,
      ),
    );
  }
  if (svc.locationiq) {
    asked.push("LocationIQ");
    jobs.push(
      locationiqSearch(query, bias).then(
        (list) => {
          const rs = list ?? [];
          steps.push(`LocationIQ returned ${rs.length} match(es).`);
          for (const g of rs) candidates.push(fromLocationIq(g, query));
        },
        keep,
      ),
    );
  }
  if (svc.tomtom) {
    asked.push("TomTom");
    jobs.push(
      tomtomGeocode(query, bias).then(
        (list) => {
          const rs = list ?? [];
          steps.push(`TomTom returned ${rs.length} match(es).`);
          for (const g of rs) candidates.push(fromTomTom(g, query));
        },
        keep,
      ),
    );
  }
  if (svc.opencage) {
    asked.push("OpenCage");
    jobs.push(
      opencageGeocode(query, bias).then(
        (list) => {
          const rs = list ?? [];
          steps.push(`OpenCage returned ${rs.length} match(es).`);
          for (const g of rs) candidates.push(fromOpenCage(g, query));
        },
        keep,
      ),
    );
  }
  if (svc.geoapify) {
    asked.push("Geoapify");
    jobs.push(
      geoapifySearch(query, bias).then(
        (list) => {
          const rs = list ?? [];
          steps.push(`Geoapify returned ${rs.length} match(es).`);
          for (const g of rs) candidates.push(fromGeoapify(g, query));
        },
        keep,
      ),
    );
  }
  if (svc.mappls) {
    asked.push("Mappls");
    jobs.push(
      mapplsGeocode(query).then(
        (list) => {
          const rs = list ?? [];
          steps.push(`Mappls returned ${rs.length} match(es).`);
          for (const m of rs) {
            const r = fromMappls(m, query);
            if (r) candidates.push(r);
            else if (m.formattedAddress || m.eLoc) {
              notes.push(
                `Mappls matched “${m.formattedAddress ?? query}” at ${m.geocodeLevel ?? "an unknown"} level${m.eLoc ? ` (eLoc ${m.eLoc})` : ""}, but sent no coordinates for this key, so it isn't placed on the map. Ask Mappls support to include latitude/longitude in geocoding responses.`,
              );
            }
          }
        },
        keep,
      ),
    );
  }
  if (svc.google) {
    asked.push("Google");
    jobs.push(
      geocode(query).then(
        (g) => {
          steps.push(`Google Geocoding returned ${g.status}.`);
          for (const r of g.results.slice(0, 3)) candidates.push(fromGeocoding(r, g.status, query));
        },
        keep,
      ),
      textSearch(query, bias).then(
        (places) => {
          steps.push(`Google Places returned ${places.length} result(s).`);
          for (const p of places.slice(0, 3)) {
            const matched = nameAppearsIn(p.displayName?.text, placeName ?? query);
            const r = fromPlace(p, "Google Places text search", placeName || looksLikeName(query) ? matched : null);
            if (r) candidates.push(r);
          }
        },
        keep,
      ),
    );
  }
  await Promise.all(jobs);
  // Nominatim's public server allows only light use, so it is asked only when nothing else found a match.
  if (svc.nominatim && !candidates.length) {
    asked.push("OpenStreetMap Nominatim");
    try {
      const rs = (await nominatimSearch(query)) ?? [];
      steps.push(`OpenStreetMap Nominatim returned ${rs.length} match(es).`);
      for (const g of rs) candidates.push(fromNominatim(g, query));
    } catch (e) {
      keep(e);
    }
  }
  if (!asked.length) {
    errors.push(
      new GoogleApiError(
        "geocoding",
        "MISSING_KEY",
        "No geocoding service is configured",
        null,
        "Add at least one key: OLA_MAPS_API_KEY, LOCATIONIQ_API_KEY, GEOAPIFY_API_KEY, TOMTOM_API_KEY, OPENCAGE_API_KEY, DELHIVERY_MAPS_API_KEY, MAPPLS_ACCESS_TOKEN or GOOGLE_MAPS_API_KEY (Render → Environment), then redeploy.",
      ).toJSON(),
    );
  }
  return { candidates: rankCandidates(candidates), errors, notes, steps, asked };
}

function looksLikeName(q: string) {
  return /^[A-Za-z][A-Za-z&'. -]{2,40}\s/.test(q) && !/^\d/.test(q);
}

const EVIDENCE_RANK = { strong: 0, moderate: 1, weak: 2 } as const;
const SOURCE_RANK: Record<string, number> = {
  google_places: 0, // a named business that matched is the most specific thing a search can return
  delhivery: 1,
  ola_maps: 2,
  mappls: 3,
  geoapify: 4,
  tomtom: 5,
  locationiq: 6,
  opencage: 7,
  nominatim: 8,
  google_geocoding: 9,
};

/**
 * Order by each result's own evidence, then by service. Near-duplicates (same id or
 * within 15 m) are folded into the better one; no coordinates are ever averaged.
 */
export function rankCandidates(cands: LocationResult[]): LocationResult[] {
  const sorted = [...cands].sort(
    (a, b) =>
      EVIDENCE_RANK[a.evidence] - EVIDENCE_RANK[b.evidence] ||
      (a.partialMatch ? 1 : 0) - (b.partialMatch ? 1 : 0) ||
      (SOURCE_RANK[a.source] ?? 9) - (SOURCE_RANK[b.source] ?? 9),
  );
  const out: LocationResult[] = [];
  for (const c of sorted) {
    if (out.some((o) => (o.placeId && o.placeId === c.placeId) || (o.source === c.source && haversineM(o.location, c.location) < 15))) continue;
    out.push(c);
  }
  return out;
}
