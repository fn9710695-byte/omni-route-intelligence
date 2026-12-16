import { readFileSync } from "node:fs";
import { describe, expect, it, vi, afterAll } from "vitest";
vi.mock("server-only", () => ({}));
delete process.env.GOOGLE_MAPS_API_KEY; // these tests run with no Google key on purpose

import { analyzeText } from "@/lib/analyze";
import { ocr, sniffImageType } from "@/lib/ocr";

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url));

describe("screenshot pipeline (real OCR, no Google key)", () => {
  it("validates file types by content", () => {
    expect(sniffImageType(fx("gps-camera.png"))).toBe("image/png");
    expect(sniffImageType(Buffer.from("not an image at all"))).toBeNull();
  });

  it("GPS camera photo → screenshot-provided coordinates, Google error reported, not faked", async () => {
    const { text } = await ocr(fx("gps-camera.png"));
    const a = await analyzeText(text, null);
    expect(a.primary?.source).toBe("screenshot_coordinates");
    expect(a.primary?.location).toEqual({ lat: 12.935215, lng: 77.624512 });
    expect(a.primary?.googleStatus).toBeNull();
    expect(a.primary?.formattedAddress).toBeNull();
    expect(a.primary?.digipin).toMatch(/^[23456789CJKLMPFT]{10}$/);
    // A missing Google key only means no address is added; the exact point stands.
    expect(a.googleErrors).toEqual([]);
    expect(a.steps.join(" ")).toMatch(/No address added/);
  });

  it("map link in screenshot → pin from the link", async () => {
    const { text } = await ocr(fx("shared-map-link.png"));
    const a = await analyzeText(text, null);
    expect(a.primary?.source).toBe("screenshot_map_link");
    expect(a.primary?.location).toEqual({ lat: 12.978412, lng: 77.640843 });
  });

  it("Google Maps place card → queries built, no result without Google, error explained", async () => {
    const { text } = await ocr(fx("google-maps-place.png"));
    const a = await analyzeText(text, null);
    expect(a.extracted.placeName).toBe("Waleed Ventures");
    expect(a.queries[0]).toContain("Waleed Ventures");
    expect(a.queries[0]).toContain("560029");
    expect(a.primary).toBeNull();
    expect(a.googleErrors.map((e) => e.status)).toContain("MISSING_KEY");
    expect(a.googleErrors[0].hint).toMatch(/OLA_MAPS_API_KEY, LOCATIONIQ_API_KEY, GEOAPIFY_API_KEY, TOMTOM_API_KEY, OPENCAGE_API_KEY/);
  });

  it("pin-only WhatsApp screen → no pretend location, clear warning", async () => {
    const { text } = await ocr(fx("whatsapp-live-pin-only.png"));
    const a = await analyzeText(text, null);
    expect(a.primary).toBeNull();
    expect(a.extracted.apps).toContain("WhatsApp");
    expect(a.warnings.join(" ")).toMatch(/can't be read from the picture/);
  });
});
