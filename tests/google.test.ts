import { describe, expect, it, vi, afterEach } from "vitest";
vi.mock("server-only", () => ({}));
import { explainGoogleError } from "@/lib/google/errors";
import { rankCandidates } from "@/lib/analyze";
import { fromGeocoding, nameAppearsIn } from "@/lib/result";

describe("explainGoogleError", () => {
  it.each([
    ["REQUEST_DENIED", "You must enable Billing on the Google Cloud Project", /Billing/],
    ["REQUEST_DENIED", "The provided API key is invalid.", /invalid/],
    ["REQUEST_DENIED", "This API project is not authorized to use this API.", /not enabled/],
    ["PERMISSION_DENIED", "Requests from referer <empty> are blocked. API_KEY_HTTP_REFERRER_BLOCKED", /website/],
    ["PERMISSION_DENIED", "Places API (New) has not been used in project 123 before or it is disabled. SERVICE_DISABLED", /Places API \(New\)/],
    ["OVER_QUERY_LIMIT", "", /quota/],
    ["ZERO_RESULTS", "", /no match/],
    ["MISSING_KEY", "", /GOOGLE_MAPS_API_KEY/],
  ])("%s: %s", (status, msg, re) => {
    const api = /Places/.test(msg) ? "places-text-search" : "geocoding";
    expect(explainGoogleError(api as never, status, msg)).toMatch(re);
  });
});

const geo = (lt: string, partial = false, lat = 12.9, id = "g1") =>
  fromGeocoding(
    { formatted_address: "x", place_id: id, types: [], partial_match: partial, geometry: { location: { lat, lng: 77.6 }, location_type: lt as never }, address_components: [] },
    "OK",
    "q",
  );

describe("ranking and evidence", () => {
  it("rooftop beats geometric centre; partial match is weak", () => {
    const r = rankCandidates([geo("GEOMETRIC_CENTER", false, 12.91, "a"), geo("ROOFTOP", false, 12.92, "b")]);
    expect(r[0].resultType).toBe("ROOFTOP");
    expect(geo("ROOFTOP", true).evidence).toBe("weak");
  });
  it("drops duplicates by place id", () => {
    expect(rankCandidates([geo("ROOFTOP", false, 12.9, "same"), geo("APPROXIMATE", false, 12.95, "same")])).toHaveLength(1);
  });
  it("name matching", () => {
    expect(nameAppearsIn("Waleed Ventures", "waleed ventures 12E 4th cross")).toBe(true);
    expect(nameAppearsIn("Forum Mall", "waleed ventures")).toBe(false);
  });
});

describe("Delhivery 401 details (from its API spec)", () => {
  it.each([
    ['{"detail":"Token has expired"}', "HTTP_401", /expired/],
    ['{"detail":"Missing or invalid Authorization header"}', "HTTP_401", /missing or badly formatted/],
    ['{"detail":"Invalid token"}', "HTTP_401", /doesn't accept this token/],
    ["", "HTTP_429", /50 requests per 24 hours/],
  ])("%s", (body, status, re) => {
    expect(explainGoogleError("delhivery-geocode", status, body)).toMatch(re);
  });
});
