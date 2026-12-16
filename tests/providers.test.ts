import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { analyzeText } from "@/lib/analyze";
import { encodeDigipin, formatDigipin } from "@/lib/geo/digipin";
import { searchAll } from "@/lib/search";

// Response shapes below follow each provider's published documentation.
const DELHIVERY = { req_id: "x", lat: 12.917812, lng: 77.600315, error_radius: 35, metadata: { pincode: "560029" } };
const MAPPLS_WITH_COORDS = {
  copResults: [
    {
      houseNumber: "12E",
      street: "4th Main",
      subLocality: "New Gurappana Palya",
      city: "Bengaluru",
      state: "Karnataka",
      pincode: "560029",
      formattedAddress: "12E, 4th Main, New Gurappana Palya, Bengaluru, Karnataka, 560029",
      eLoc: "ABC123",
      geocodeLevel: "houseNumber",
      confidenceScore: 0.8,
      latitude: 12.917901,
      longitude: 77.600402,
    },
  ],
};
const MAPPLS_NO_COORDS = { copResults: { formattedAddress: "4th Main, New Gurappana Palya, Bengaluru", eLoc: "XYZ789", geocodeLevel: "street", confidenceScore: 0.6 } };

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
  delete process.env.GOOGLE_MAPS_API_KEY;
  process.env.DELHIVERY_MAPS_API_KEY = "test-delhivery";
  process.env.MAPPLS_ACCESS_TOKEN = "test-mappls";
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.DELHIVERY_MAPS_API_KEY;
  delete process.env.MAPPLS_ACCESS_TOKEN;
});

describe("Delhivery + Mappls search", () => {
  it("asks both, keeps each answer separately, ranks by evidence (no averaging)", async () => {
    const f = routeFetch({ "delhivery.com/geocode": json(DELHIVERY), "search.mappls.com": json(MAPPLS_WITH_COORDS) });
    const s = await searchAll("Waleed Ventures 12E 4th Cross 4th Main 560029", null, "Waleed Ventures");
    expect(s.asked).toEqual(["Delhivery", "Mappls"]);
    expect(s.candidates.map((c) => c.source)).toEqual(["delhivery", "mappls"]);
    const d = s.candidates[0];
    expect(d.location).toEqual({ lat: 12.917812, lng: 77.600315 }); // exactly Delhivery's point
    expect(d.evidence).toBe("strong");
    expect(d.precision).toMatch(/35 m/);
    expect(d.digipin).toBe(encodeDigipin(d.location));
    const m = s.candidates[1];
    expect(m.location).toEqual({ lat: 12.917901, lng: 77.600402 }); // exactly Mappls' point
    expect(m.placeId).toBe("ABC123");
    expect(m.resultType).toBe("HOUSENUMBER");
    // Auth: Delhivery bearer token, Mappls access_token query parameter
    const calls = f.mock.calls.map((c) => c as unknown as [string, RequestInit | undefined]);
    const dCall = calls.find(([u]) => u.includes("delhivery"))!;
    expect((dCall[1]!.headers as Record<string, string>).Authorization).toBe("Bearer test-delhivery");
    const mUrl = new URL(calls.find(([u]) => u.includes("mappls"))![0]);
    expect(mUrl.pathname).toBe("/search/address/geocode");
    expect(mUrl.searchParams.get("access_token")).toBe("test-mappls");
  });

  it("a Mappls match without coordinates is reported, never placed", async () => {
    routeFetch({ "delhivery.com/geocode": json({ lat: null, lng: null, error_radius: null }), "search.mappls.com": json(MAPPLS_NO_COORDS) });
    const s = await searchAll("4th Main New Gurappana Palya", null, null);
    expect(s.candidates).toEqual([]);
    expect(s.notes[0]).toMatch(/XYZ789.*no coordinates/);
  });

  it("one service failing doesn't hide the other", async () => {
    routeFetch({ "delhivery.com/geocode": json({ message: "unauthorized" }, 401), "search.mappls.com": json(MAPPLS_WITH_COORDS) });
    const s = await searchAll("12E 4th Main 560029", null, null);
    expect(s.candidates[0].source).toBe("mappls");
    expect(s.errors[0]).toMatchObject({ api: "delhivery-geocode", status: "HTTP_401" });
    expect(s.errors[0].hint).toMatch(/DELHIVERY_MAPS_API_KEY/);
  });

  it("a wide Delhivery radius is weak and ranks below a house-level Mappls match", async () => {
    routeFetch({ "delhivery.com/geocode": json({ ...DELHIVERY, error_radius: 900 }), "search.mappls.com": json(MAPPLS_WITH_COORDS) });
    const s = await searchAll("12E 4th Main 560029", null, null);
    expect(s.candidates.map((c) => `${c.source}:${c.evidence}`)).toEqual(["mappls:strong", "delhivery:weak"]);
  });
});

describe("typed input decoded exactly (no service called)", () => {
  it("DIGIPIN", async () => {
    const f = routeFetch({ "delhivery.com/rvg": json({ status: "success", data: { status: "ZERO_RESULTS", results: [] } }) });
    const code = encodeDigipin({ lat: 12.935215, lng: 77.624512 })!;
    const a = await analyzeText(`DIGIPIN ${code}`, null, "text");
    expect(a.primary?.source).toBe("screenshot_digipin");
    expect(a.primary?.digipin).toBe(code);
    expect(a.primary?.readFrom).toBe(formatDigipin(code));
    // Only an optional address lookup is made; the point comes from the DIGIPIN itself.
    expect(f.mock.calls.every((c) => String(c[0]).includes("/rvg"))).toBe(true);
  });
  it("coordinates", async () => {
    routeFetch({ "delhivery.com/rvg": json({ status: "success", data: { status: "ZERO_RESULTS", results: [] } }) });
    const a = await analyzeText("12.935215, 77.624512", null, "text");
    expect(a.primary?.location).toEqual({ lat: 12.935215, lng: 77.624512 });
    expect(a.primary?.explanation[0]).toMatch(/in the text you entered/);
  });
});

describe("Delhivery token, reverse geocoding and suggestions", () => {
  it("cleans common paste mistakes from the token", async () => {
    const { delhiveryKey } = await import("@/lib/providers/delhivery");
    process.env.DELHIVERY_MAPS_API_KEY = '  "Bearer eyJabc.def.ghi"\n';
    expect(delhiveryKey()).toBe("eyJabc.def.ghi");
    process.env.DELHIVERY_MAPS_API_KEY = "bearer eyJx";
    expect(delhiveryKey()).toBe("eyJx");
  });

  it("reverse geocoding reads Delhivery's Google-style results", async () => {
    const { delhiveryReverse } = await import("@/lib/providers/delhivery");
    const f = routeFetch({
      "delhivery.com/rvg": json({
        status: "success",
        data: {
          status: "OK",
          results: [
            {
              formatted_address: "Sunrise Apartments, Sector 14, Gurugram, Haryana 122001, India",
              types: ["address"],
              geometry: { location: { lat: 28.877074, lng: 76.619739 }, location_type: "ROOFTOP" },
              address_components: [{ long_name: "122001", short_name: "122001", types: ["postal_code"] }],
            },
          ],
        },
      }),
    });
    const r = await delhiveryReverse(28.877074, 76.619739);
    expect(r?.results[0].formatted_address).toMatch(/Sunrise Apartments/);
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-delhivery");
    expect(JSON.parse(String(init.body))).toMatchObject({ lat: 28.877074, lng: 76.619739 });
  });

  it("autosuggest maps entity_name, display_text and lat/long", async () => {
    const { delhiveryAutosuggest } = await import("@/lib/providers/delhivery");
    routeFetch({
      "delhivery.com/search": json([
        { entity_id: "785136240", entity_name: "Delhivery Hub Sector 44", display_text: "Delhivery Hub, Sector 44, Gurugram, Haryana, 122003", lat: 28.4551, long: 77.0701, entity_type: "building", score: 5210 },
      ]),
    });
    const [s] = (await delhiveryAutosuggest("delhivery hub", null))!;
    expect(s).toMatchObject({ main: "Delhivery Hub Sector 44", secondary: "Sector 44, Gurugram, Haryana, 122003", location: { lat: 28.4551, lng: 77.0701 }, type: "building" });
  });

  it("exact points get their address from Delhivery when Google isn't set", async () => {
    routeFetch({
      "delhivery.com/rvg": json({
        status: "success",
        data: { status: "OK", results: [{ formatted_address: "5th Block, Koramangala, Bengaluru 560095", types: ["address"], geometry: { location: { lat: 12.935, lng: 77.624 }, location_type: "ROOFTOP" }, address_components: [] }] },
      }),
    });
    const a = await analyzeText("12.935215, 77.624512", null, "text");
    expect(a.primary?.formattedAddress).toBe("5th Block, Koramangala, Bengaluru 560095");
    expect(a.primary?.explanation.join(" ")).toMatch(/Delhivery's nearest address/);
    expect(a.primary?.location).toEqual({ lat: 12.935215, lng: 77.624512 }); // the point itself is unchanged
  });
});

describe("Geoapify (with Delhivery)", () => {
  const GA = {
    results: [
      {
        datasource: { sourcename: "openstreetmap" },
        lat: 12.9181,
        lon: 77.6003,
        formatted: "4th Main Road, New Gurappana Palya, Bengaluru 560029, India",
        address_line1: "4th Main Road",
        address_line2: "New Gurappana Palya, Bengaluru 560029, India",
        street: "4th Main Road",
        suburb: "New Gurappana Palya",
        city: "Bengaluru",
        postcode: "560029",
        state: "Karnataka",
        country_code: "in",
        result_type: "street",
        place_id: "51abc",
        rank: { confidence: 0.9, confidence_street_level: 0.9, match_type: "match_by_street" },
      },
    ],
  };
  beforeEach(() => {
    delete process.env.MAPPLS_ACCESS_TOKEN;
    process.env.GEOAPIFY_API_KEY = "test-geoapify";
  });
  afterEach(() => {
    delete process.env.GEOAPIFY_API_KEY;
  });

  it("search uses filter=countrycode:in, format=json and apiKey; street match is moderate", async () => {
    const f = routeFetch({ "delhivery.com/geocode": json(DELHIVERY), "geoapify.com/v1/geocode/search": json(GA) });
    const s = await searchAll("12E 4th Main New Gurappana Palya 560029", { lat: 12.93, lng: 77.6 }, null);
    expect(s.asked).toEqual(["Delhivery", "Geoapify"]);
    const g = s.candidates.find((c) => c.source === "geoapify")!;
    expect(g.location).toEqual({ lat: 12.9181, lng: 77.6003 });
    expect(g.evidence).toBe("moderate");
    expect(g.resultType).toBe("STREET / MATCH_BY_STREET");
    expect(s.candidates[0].source).toBe("delhivery"); // strong (35 m) ranks first
    const url = new URL(String(f.mock.calls.find((c) => String(c[0]).includes("geoapify"))![0]));
    expect(url.searchParams.get("filter")).toBe("countrycode:in");
    expect(url.searchParams.get("format")).toBe("json");
    expect(url.searchParams.get("apiKey")).toBe("test-geoapify");
    expect(url.searchParams.get("bias")).toBe("proximity:77.6,12.93");
  });

  it("a confident building match is strong", async () => {
    routeFetch({
      "delhivery.com/geocode": json({ lat: null, lng: null }),
      "geoapify.com/v1/geocode/search": json({
        results: [{ ...GA.results[0], result_type: "building", rank: { confidence: 0.95, confidence_building_level: 0.95, match_type: "full_match" } }],
      }),
    });
    const s = await searchAll("x", null, null);
    expect(s.candidates[0]).toMatchObject({ source: "geoapify", evidence: "strong", partialMatch: false });
  });

  it("exact points fall back to Geoapify's address when Delhivery has none", async () => {
    routeFetch({
      "delhivery.com/rvg": json({ status: "success", data: { status: "ZERO_RESULTS", results: [] } }),
      "geoapify.com/v1/geocode/reverse": json({ results: [{ ...GA.results[0], formatted: "Koramangala, Bengaluru 560095, India", result_type: "suburb" }] }),
    });
    const a = await analyzeText("12.935215, 77.624512", null, "text");
    expect(a.primary?.formattedAddress).toBe("Koramangala, Bengaluru 560095, India");
    expect(a.primary?.explanation.join(" ")).toMatch(/Geoapify's nearest address/);
  });
});
