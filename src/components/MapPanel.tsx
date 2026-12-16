"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { LatLng } from "@/lib/geo/basics";
import { BROWSER_KEY, MAP_ID, loadGoogleMaps, onMapsAuthFailure } from "@/lib/client/googleMaps";
import type { LocationResult } from "@/lib/client/types";
import { OpenMap, type OpenMapKind } from "./OpenMap";

/**
 * Which map to draw. NEXT_PUBLIC_MAP_STYLE can force "google", "geoapify", "delhivery" or "osm".
 * Default: Google if its browser key is set, else Geoapify if its map key is set, else free OpenStreetMap.
 */
const STYLE = (process.env.NEXT_PUBLIC_MAP_STYLE?.trim().toLowerCase() || "") as "" | "google" | "geoapify" | "delhivery" | "osm";
const GEOAPIFY_MAP_KEY = process.env.NEXT_PUBLIC_GEOAPIFY_MAP_KEY?.trim() || "";
const OPEN_KIND: OpenMapKind | null =
  STYLE === "delhivery"
    ? "delhivery"
    : STYLE === "osm"
      ? "osm"
      : STYLE === "geoapify"
        ? GEOAPIFY_MAP_KEY
          ? "geoapify"
          : "osm"
        : STYLE === "google"
          ? null
          : BROWSER_KEY
            ? null
            : GEOAPIFY_MAP_KEY
              ? "geoapify"
              : "osm";

interface Props {
  primary: LocationResult | null;
  alternatives: LocationResult[];
  onAdjust: (p: LatLng) => void;
  onPickAlternative: (i: number) => void;
}

const INDIA = { lat: 20.5937, lng: 78.9629 };

export function MapPanel(props: Props) {
  if (OPEN_KIND) return <OpenMap kind={OPEN_KIND} {...props} />;
  return <GoogleMap {...props} />;
}

function GoogleMap({ primary, alternatives, onAdjust, onPickAlternative }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const markerRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const altRefs = useRef<google.maps.marker.AdvancedMarkerElement[]>([]);
  const libs = useRef<{ marker: google.maps.MarkerLibrary } | null>(null);
  const [error, setError] = useState<string | null>(BROWSER_KEY ? null : "missing-key");
  const [ready, setReady] = useState(false);
  const adjustRef = useRef(onAdjust);
  adjustRef.current = onAdjust;
  const pickRef = useRef(onPickAlternative);
  pickRef.current = onPickAlternative;

  useEffect(() => {
    if (!BROWSER_KEY || !el.current) return;
    let cancelled = false;
    const off = onMapsAuthFailure((m) => setError(m));
    (async () => {
      try {
        await loadGoogleMaps();
        const { Map } = (await google.maps.importLibrary("maps")) as google.maps.MapsLibrary;
        const marker = (await google.maps.importLibrary("marker")) as google.maps.MarkerLibrary;
        if (cancelled || !el.current) return;
        libs.current = { marker };
        const map = new Map(el.current, {
          center: INDIA,
          zoom: 5,
          mapId: MAP_ID,
          mapTypeControl: true,
          mapTypeControlOptions: { mapTypeIds: ["roadmap", "satellite", "hybrid"], position: google.maps.ControlPosition.TOP_LEFT },
          zoomControl: true,
          streetViewControl: false,
          fullscreenControl: true,
          gestureHandling: "greedy",
          clickableIcons: false,
        });
        // Click anywhere to move the marker there (manual adjustment).
        map.addListener("click", (e: google.maps.MapMouseEvent) => {
          if (e.latLng && markerRef.current) adjustRef.current({ lat: e.latLng.lat(), lng: e.latLng.lng() });
        });
        mapRef.current = map;
        setReady(true);
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const marker = libs.current?.marker;
    if (!ready || !map || !marker) return;
    altRefs.current.forEach((m) => (m.map = null));
    altRefs.current = [];

    if (!primary) {
      if (markerRef.current) markerRef.current.map = null;
      markerRef.current = null;
      return;
    }
    const pos = primary.location;
    const manual = primary.source === "manual_adjustment";
    const pin = new marker.PinElement({
      background: manual ? "#f59e0b" : "#0b8a4b",
      borderColor: manual ? "#b45309" : "#06582f",
      glyphColor: "#ffffff",
      scale: 1.25,
    });
    if (!markerRef.current) {
      markerRef.current = new marker.AdvancedMarkerElement({ map, position: pos, content: pin.element, gmpDraggable: true, title: "Drag to adjust" });
      markerRef.current.addListener("dragend", () => {
        const p = markerRef.current!.position as google.maps.LatLngLiteral | google.maps.LatLng | null;
        if (!p) return;
        const ll = p instanceof google.maps.LatLng ? { lat: p.lat(), lng: p.lng() } : { lat: p.lat, lng: p.lng };
        adjustRef.current(ll);
      });
    } else {
      markerRef.current.position = pos;
      markerRef.current.content = pin.element;
    }

    alternatives.forEach((a, i) => {
      const p = new marker.PinElement({ background: "#ffffff", borderColor: "#6b7280", glyphText: String(i + 2), glyphColor: "#111827", scale: 0.85 });
      const m = new marker.AdvancedMarkerElement({ map, position: a.location, content: p.element, title: `Alternative ${i + 2}: ${a.name ?? a.formattedAddress ?? ""}` });
      m.addListener("click", () => pickRef.current(i));
      altRefs.current.push(m);
    });

    if (!manual) {
      map.panTo(pos);
      map.setZoom(primary.resultType === "APPROXIMATE" ? 14 : 18);
    }
  }, [primary, alternatives, ready]);

  if (error) {
    return (
      <div className="flex h-full min-h-72 flex-col items-center justify-center gap-3 bg-neutral-50 p-6 text-center">
        <p className="text-lg font-semibold">The map isn&rsquo;t available</p>
        <p className="max-w-md text-sm text-neutral-600 [overflow-wrap:anywhere]">
          {error === "missing-key"
            ? "Set NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY (a browser key restricted to your website) to show the Google Map. Search and screenshot results still work below."
            : error}
        </p>
        <Link href="/diagnostics" className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold text-omni hover:bg-white">
          Open API diagnostics
        </Link>
      </div>
    );
  }
  return (
    <div className="relative h-full min-h-72">
      <div ref={el} className="h-full min-h-72 w-full" aria-label="Map" />
      {!ready && <div className="absolute inset-0 grid place-items-center bg-neutral-50 text-sm font-semibold text-neutral-500">Loading Google Map…</div>}
      {ready && primary && (
        <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-3 py-1.5 text-xs font-medium text-white">
          Drag the pin or tap the map to adjust
        </p>
      )}
    </div>
  );
}
