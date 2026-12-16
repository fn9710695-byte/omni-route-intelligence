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
    const f = routeFetch({});
    const code = encodeDigipin({ lat: 12.935215, lng: 77.624512 })!;
    const a = await analyzeText(`DIGIPIN ${code}`, null, "text");
    expect(a.primary?.source).toBe("screenshot_digipin");
    expect(a.primary?.digipin).toBe(code);
    expect(a.primary?.readFrom).toBe(formatDigipin(code));
    expect(f).not.toHaveBeenCalled();
  });
  it("coordinates", async () => {
    routeFetch({});
    const a = await analyzeText("12.935215, 77.624512", null, "text");
    expect(a.primary?.location).toEqual({ lat: 12.935215, lng: 77.624512 });
    expect(a.primary?.explanation[0]).toMatch(/in the text you entered/);
  });
});
