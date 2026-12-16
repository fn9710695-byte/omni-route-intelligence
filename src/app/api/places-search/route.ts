import { NextResponse } from "next/server";
import { z } from "zod";
import { autocomplete, placeDetails, serverKey, textSearch } from "@/lib/google/client";
import { GoogleApiError } from "@/lib/google/errors";
import { delhiveryAutosuggest, delhiveryKey } from "@/lib/providers/delhivery";
import { geoapifyAutocomplete, geoapifyKey } from "@/lib/providers/geoapify";
import { fromPlace, nameAppearsIn, withDigipin } from "@/lib/result";
import { badRequest, googleFailure, limited } from "@/lib/server/http";

export const runtime = "nodejs";

const LatLng = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("autocomplete"), input: z.string().trim().min(3).max(200), sessionToken: z.string().uuid(), bias: LatLng.nullish() }),
  z.object({ action: z.literal("details"), placeId: z.string().min(10).max(300), sessionToken: z.string().uuid().optional() }),
  z.object({ action: z.literal("text"), query: z.string().trim().min(2).max(300), bias: LatLng.nullish() }),
  // A Delhivery suggestion already carries its point; this turns it into a full result.
  z.object({
    action: z.literal("pick"),
    main: z.string().max(200),
    secondary: z.string().max(300),
    type: z.string().max(40).optional(),
    provider: z.enum(["Delhivery", "Geoapify"]).optional(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
]);

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return badRequest("Invalid Places request.");
  const b = parsed.data;
  // Autocomplete fires while typing (debounced in the browser), so it gets a higher limit.
  const tooMany = limited(req, `places-${b.action}`, b.action === "autocomplete" ? 120 : 40);
  if (tooMany) return tooMany;
  try {
    if (b.action === "autocomplete") {
      // Delhivery first (India specialist, no Google needed); Google only if Delhivery isn't set up.
      if (delhiveryKey()) {
        try {
          const list = (await delhiveryAutosuggest(b.input, b.bias ?? null)) ?? [];
          return NextResponse.json({
            status: "OK",
            provider: "Delhivery",
            suggestions: list.map((s) => ({ placeId: `dl:${s.id}`, main: s.main, secondary: s.secondary, location: s.location, type: s.type })),
          });
        } catch (e) {
          if (!geoapifyKey() && !serverKey()) throw e;
        }
      }
      if (geoapifyKey()) {
        try {
          const list = (await geoapifyAutocomplete(b.input, b.bias ?? null)) ?? [];
          return NextResponse.json({
            status: "OK",
            provider: "Geoapify",
            suggestions: list.map((g, i) => ({
              placeId: `ga:${g.placeId ?? i}`,
              main: g.addressLine1 ?? g.formatted ?? "",
              secondary: g.addressLine2 ?? "",
              location: { lat: g.lat, lng: g.lon },
              type: g.resultType,
            })),
          });
        } catch (e) {
          if (!serverKey()) throw e;
        }
      }
      if (!serverKey()) {
        throw new GoogleApiError("delhivery-autosuggest", "MISSING_KEY", "No suggestion service is configured", null, "Add DELHIVERY_MAPS_API_KEY or GEOAPIFY_API_KEY to get suggestions while typing. Press Search to look up an address anyway.");
      }
      return NextResponse.json({ status: "OK", provider: "Google", suggestions: await autocomplete(b.input, b.sessionToken, b.bias ?? null) });
    }
    if (b.action === "pick") {
      const provider = b.provider ?? "Delhivery";
      const isPlace = ["building", "poi", "landmark", "amenity", "amenity_name"].includes((b.type ?? "").toLowerCase());
      return NextResponse.json({
        status: "OK",
        result: withDigipin({
          source: provider === "Geoapify" ? "geoapify" : "delhivery",
          location: { lat: b.lat, lng: b.lng },
          formattedAddress: [b.main, b.secondary].filter(Boolean).join(", "),
          name: b.main || null,
          placeId: null,
          resultType: "AUTOSUGGEST",
          precision: isPlace ? `${provider}'s listed point for this building or place` : `${provider}'s point for this area or street`,
          types: b.type ? [b.type] : [],
          addressComponents: [],
          googleStatus: null,
          partialMatch: false,
          evidence: isPlace ? "moderate" : "weak",
          explanation: [
            `You picked the ${provider} suggestion “${b.main}”. The point is ${provider}'s listed location for this ${(b.type || "place").replace("_", " ")}.`,
            "For a big building or area, the door can be some distance away. Drag the pin, or ask the customer for their exact location.",
          ],
        }),
      });
    }
    if (b.action === "details") {
      const p = await placeDetails(b.placeId, b.sessionToken);
      return NextResponse.json({ status: "OK", result: fromPlace(p, "Google Place Details for your selected suggestion", null) });
    }
    const places = await textSearch(b.query, b.bias ?? null);
    const results = places.map((p) => fromPlace(p, "Google Places text search", nameAppearsIn(p.displayName?.text, b.query))).filter(Boolean);
    return NextResponse.json({ status: results.length ? "OK" : "ZERO_RESULTS", results });
  } catch (e) {
    return googleFailure(e);
  }
}
