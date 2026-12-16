import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { explainGoogleError } from "@/lib/google/errors";
import { reverseChain } from "@/lib/reverse";
import { searchAll } from "@/lib/search";

// Shapes follow Ola Maps' (Google-style) and LocationIQ's (Nominatim-style, string coordinates) documented responses.
const OLA_GEOCODE = {
  status: "ok",
  geocodingResults: [
    {
      formatted_address: "12E, 4th Main Rd, New Gurappana Palya, Bengaluru, Karnataka 560029",
      place_id: "ola:abc",
      types: ["street_address"],
      geometry: { location: { lat: 12.91791, lng: 77.60041 }, location_type: "rooftop" },
      address_components: [{ long_name: "560029", short_name: "560029", types: ["postal_code"] }],
    },
  ],
};
const LIQ_SEARCH = [
  {
    place_id: "333",
    lat: "12.9180",
    lon: "77.6005",
    display_name: "4th Main Road, New Gurappana Palya, Bengaluru, Karnataka, 560029, India",
    class: "highway",
    type: "residential",
    address: { road: "4th Main Road", suburb: "New Gurappana Palya", city: "Bengaluru", postcode: "560029" },
  },
];

function routeFetch(handlers: Record<string, () => Response>) {
  const f = vi.fn(async (url: string | URL) => {
    const u = String(url);
    for (const [k, h] of Object.entries(handlers)) if (u.includes(k)) return h();
    throw new Error(`unexpected fetch ${u.split("?")[0]}`);
  });
  vi.stubGlobal("fetch", f);
  return f;
}
const json = (b: unknown, status = 200) => () => new Response(JSON.stringify(b), { status });

beforeEach(() => {
  for (const k of ["GOOGLE_MAPS_API_KEY", "DELHIVERY_MAPS_API_KEY", "MAPPLS_ACCESS_TOKEN", "GEOAPIFY_API_KEY"]) delete process.env[k];
  process.env.OLA_MAPS_API_KEY = "test-ola";
  process.env.LOCATIONIQ_API_KEY = "test-liq";
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.OLA_MAPS_API_KEY;
  delete process.env.LOCATIONIQ_API_KEY;
});

describe("Ola Maps + LocationIQ search", () => {
  it("asks both, keeps each exact point, and ranks Ola's rooftop match first", async () => {
    const f = routeFetch({ "api.olamaps.io/places/v1/geocode": json(OLA_GEOCODE), "locationiq.com/v1/search": json(LIQ_SEARCH) });
    const s = await searchAll("12E 4th Main New Gurappana Palya 560029", null, null);
    expect(s.asked).toEqual(["Ola Maps", "LocationIQ"]);
    expect(s.candidates.map((c) => c.source)).toEqual(["ola_maps", "locationiq"]);
    expect(s.candidates[0].location).toEqual({ lat: 12.91791, lng: 77.60041 });
    expect(s.candidates[0].evidence).toBe("strong");
    expect(s.candidates[0].googleStatus).toBeNull();
    expect(s.candidates[1].location).toEqual({ lat: 12.918, lng: 77.6005 }); // strings parsed, not rounded
    expect(s.candidates[1].evidence).toBe("weak");
    const urls = f.mock.calls.map((c) => new URL(String(c[0])));
    expect(urls.find((u) => u.host === "api.olamaps.io")!.searchParams.get("api_key")).toBe("test-ola");
    const lq = urls.find((u) => u.host.endsWith("locationiq.com"))!;
    expect(lq.searchParams.get("key")).toBe("test-liq");
    expect(lq.searchParams.get("countrycodes")).toBe("in");
  });

  it("LocationIQ 'Unable to geocode' (404) is no match, not an error", async () => {
    routeFetch({ "api.olamaps.io": json({ geocodingResults: [] }), "locationiq.com": json({ error: "Unable to geocode" }, 404) });
    const s = await searchAll("nowhere at all", null, null);
    expect(s.candidates).toEqual([]);
    expect(s.errors).toEqual([]);
  });

  it("a refused key becomes a readable error with the fix", async () => {
    routeFetch({ "api.olamaps.io": json({ message: "Invalid API key" }, 401), "locationiq.com": json({ error: "Invalid key" }, 401) });
    const s = await searchAll("MG Road Bengaluru", null, null);
    expect(s.errors.map((e) => e.api).sort()).toEqual(["locationiq-geocode", "ola-geocode"]);
    expect(JSON.stringify(s.errors)).not.toContain("test-ola"); // keys never echoed
    expect(JSON.stringify(s.errors)).not.toContain("test-liq");
  });

  it("address lookup order is Ola Maps, then LocationIQ", () => {
    expect(reverseChain(12.9, 77.6).map(([n]) => n)).toEqual(["Ola Maps", "LocationIQ"]);
  });
});

describe("hints", () => {
  it.each([
    ["locationiq-geocode", "HTTP_429", "Rate Limited Day", /5,000/],
    ["locationiq-geocode", "HTTP_401", "Key not active - Please write to hello@locationiq.com", /confirm your email/i],
    ["ola-geocode", "HTTP_401", "", /OLA_MAPS_API_KEY/],
  ] as const)("%s %s", (api, status, msg, re) => {
    expect(explainGoogleError(api, status, msg)).toMatch(re);
  });
});

import { _clearNominatimForTests } from "@/lib/providers/nominatim";

describe("TomTom, OpenCage, Nominatim", () => {
  const TOMTOM = {
    results: [
      {
        id: "IN/PAD/1",
        type: "Point Address",
        matchConfidence: { score: 0.95 },
        position: { lat: 12.91792, lon: 77.60042 },
        address: { streetNumber: "12E", streetName: "4th Main Road", municipality: "Bengaluru", postalCode: "560029", freeformAddress: "12E 4th Main Road, Bengaluru 560029" },
      },
    ],
  };
  const OPENCAGE = {
    status: { code: 200, message: "OK" },
    results: [{ geometry: { lat: 12.9181, lng: 77.6006 }, formatted: "4th Main Road, Bengaluru 560029, India", confidence: 9, components: { _type: "road", road: "4th Main Road", postcode: "560029" } }],
  };
  beforeEach(() => {
    delete process.env.OLA_MAPS_API_KEY;
    delete process.env.LOCATIONIQ_API_KEY;
    process.env.TOMTOM_API_KEY = "test-tt";
    process.env.OPENCAGE_API_KEY = "test-oc";
    process.env.NOMINATIM_ENABLED = "1";
    _clearNominatimForTests();
  });
  afterEach(() => {
    for (const k of ["TOMTOM_API_KEY", "OPENCAGE_API_KEY", "NOMINATIM_ENABLED"]) delete process.env[k];
  });

  it("asks TomTom and OpenCage; Nominatim is skipped when they found something", async () => {
    const f = routeFetch({ "api.tomtom.com/search/2/geocode": json(TOMTOM), "api.opencagedata.com": json(OPENCAGE) });
    const s = await searchAll("12E 4th Main Road Bengaluru 560029", null, null);
    expect(s.asked).toEqual(["TomTom", "OpenCage"]);
    expect(s.candidates.map((c) => [c.source, c.evidence])).toEqual([
      ["tomtom", "strong"],
      ["opencage", "weak"],
    ]);
    expect(s.candidates[0].location).toEqual({ lat: 12.91792, lng: 77.60042 });
    expect(f.mock.calls.some((c) => String(c[0]).includes("nominatim"))).toBe(false);
    const oc = new URL(String(f.mock.calls.find((c) => String(c[0]).includes("opencage"))![0]));
    expect(oc.searchParams.get("countrycode")).toBe("in");
  });

  it("Nominatim is the last resort, identifies the app, and answers repeats from its cache", async () => {
    const NOM = [{ place_id: 9, lat: "12.9", lon: "77.6", display_name: "Somewhere, Bengaluru", category: "place", type: "suburb", address: {} }];
    const f = routeFetch({ "api.tomtom.com": json({ results: [] }), "api.opencagedata.com": json({ results: [] }), "nominatim.openstreetmap.org/search": json(NOM) });
    const s = await searchAll("Somewhere Bengaluru", null, null);
    expect(s.asked).toEqual(["TomTom", "OpenCage", "OpenStreetMap Nominatim"]);
    expect(s.candidates[0].source).toBe("nominatim");
    expect(s.candidates[0].resultType).toBe("PLACE/SUBURB");
    const call = f.mock.calls.find((c) => String(c[0]).includes("nominatim"))! as unknown as [string, RequestInit];
    expect((call[1].headers as Record<string, string>)["User-Agent"]).toMatch(/^OMNI-GeoLocator\//);
    await searchAll("Somewhere Bengaluru", null, null);
    expect(f.mock.calls.filter((c) => String(c[0]).includes("nominatim")).length).toBe(1);
  });

  it("OpenCage 402 explains the daily quota", () => {
    expect(explainGoogleError("opencage-geocode", "HTTP_402", "quota exceeded")).toMatch(/2,500/);
  });
});
