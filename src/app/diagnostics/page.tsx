"use client";

import { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/Header";
import { BROWSER_KEY, MAP_ID, loadGoogleMaps, onMapsAuthFailure } from "@/lib/client/googleMaps";

const MAP_STYLE = process.env.NEXT_PUBLIC_MAP_STYLE?.trim().toLowerCase() || "";
const GEOAPIFY_MAP_KEY = process.env.NEXT_PUBLIC_GEOAPIFY_MAP_KEY?.trim() || "";

interface Check {
  label: string;
  ok: boolean;
  status: string;
  httpStatus: number | null;
  message: string;
  hint: string;
  ms: number;
}
type KeyHint = { length: number; endsWith: string; looksLikeGoogleKey: boolean } | null;
interface Diag {
  serverKey: KeyHint;
  delhivery: KeyHint;
  mappls: KeyHint;
  geoapify: KeyHint;
  ola?: KeyHint;
  locationiq?: KeyHint;
  tomtom?: KeyHint;
  opencage?: KeyHint;
  nominatim?: boolean;
  browserKeySet: boolean;
  checks: Check[];
  checkedAt: string;
  fullDelhiveryCheck?: boolean;
}

export default function Diagnostics() {
  const [diag, setDiag] = useState<Diag | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [js, setJs] = useState<{ ok: boolean | null; msg: string }>({ ok: null, msg: "Checking…" });

  const run = useCallback(async (full = false) => {
    setLoading(true);
    setErr(null);
    try {
      const r = await fetch(`/api/diagnostics${full ? "?full=1" : ""}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setDiag(j);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    run();
    if (!BROWSER_KEY) return;
    const off = onMapsAuthFailure((m) => setJs({ ok: false, msg: m }));
    loadGoogleMaps()
      .then(async () => {
        // A tiny hidden map confirms the key is accepted (auth failures arrive via gm_authFailure).
        const div = document.createElement("div");
        div.style.cssText = "width:10px;height:10px;position:absolute;left:-9999px";
        document.body.appendChild(div);
        const { Map } = (await google.maps.importLibrary("maps")) as google.maps.MapsLibrary;
        new Map(div, { center: { lat: 12.97, lng: 77.59 }, zoom: 12, mapId: MAP_ID });
        setTimeout(() => {
          setJs((s) => (s.ok === false ? s : { ok: true, msg: `Loaded (version ${google.maps.version}).` }));
          div.remove();
        }, 2500);
      })
      .catch((e) => setJs({ ok: false, msg: (e as Error).message }));
    return () => {
      off();
    };
  }, [run]);

  const Row = ({ label, ok, children }: { label: string; ok: boolean | null; children: React.ReactNode }) => (
    <li className="flex gap-3 border-t border-neutral-100 py-3 first:border-t-0">
      <span className={`mt-1 size-3 shrink-0 rounded-full ${ok === null ? "bg-neutral-300" : ok ? "bg-omni" : "bg-red-600"}`} aria-hidden />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p className="font-semibold">
          {label} <span className="sr-only">{ok === null ? "checking" : ok ? "working" : "problem"}</span>
        </p>
        <div className="text-sm text-neutral-700">{children}</div>
      </div>
    </li>
  );

  return (
    <div className="min-h-dvh">
      <Header active="diagnostics" />
      <main className="mx-auto max-w-3xl space-y-6 p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">API diagnostics</h1>
            <p className="text-sm text-neutral-600">Live checks against every service you've set up with your configured keys. Keys are never shown in full.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => run(false)} disabled={loading} className="min-h-11 rounded-xl bg-omni px-4 font-semibold text-white disabled:opacity-50">
              {loading ? "Checking…" : "Run checks again"}
            </button>
            {diag?.delhivery && (
              <button onClick={() => run(true)} disabled={loading} className="min-h-11 rounded-xl border border-neutral-300 px-4 font-semibold hover:border-omni disabled:opacity-50">
                Also check Delhivery reverse + autosuggest
              </button>
            )}
          </div>
        </div>

        {err && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">Diagnostics failed: {err}</p>}
        {diag?.delhivery && (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            Delhivery&rsquo;s public gateway allows 50 requests per 24 hours. Each check here uses 1 (or 3 with the extra button), and each address search uses 1.
          </p>
        )}

        <ul className="rounded-2xl border border-neutral-200 px-4">
          <Row label="Delhivery Maps (DELHIVERY_MAPS_API_KEY), optional" ok={diag ? (diag.delhivery ? true : null) : null}>
            {!diag ? "Checking…" : diag.delhivery ? `Configured: ${diag.delhivery.length} characters, ending in “${diag.delhivery.endsWith}”.` : "Not set. Add a token from the Delhivery Maps portal to use Delhivery first."}
          </Row>
          <Row label="Ola Maps (OLA_MAPS_API_KEY), optional" ok={diag ? (diag.ola ? true : null) : null}>
            {!diag ? "Checking…" : diag.ola ? `Configured: ${diag.ola.length} characters, ending in “${diag.ola.endsWith}”.` : "Not set. Add an API key from maps.olakrutrim.com (100,000 free requests per API each month)."}
          </Row>
          <Row label="LocationIQ (LOCATIONIQ_API_KEY), optional" ok={diag ? (diag.locationiq ? true : null) : null}>
            {!diag ? "Checking…" : diag.locationiq ? `Configured: ${diag.locationiq.length} characters, ending in “${diag.locationiq.endsWith}”.` : "Not set. Add an access token from my.locationiq.com (5,000 free requests a day)."}
          </Row>
          <Row label="TomTom (TOMTOM_API_KEY), optional" ok={diag ? (diag.tomtom ? true : null) : null}>
            {!diag ? "Checking…" : diag.tomtom ? `Configured: ${diag.tomtom.length} characters, ending in “${diag.tomtom.endsWith}”.` : "Not set. Add a key from developer.tomtom.com (20,000 free geocoding requests a month)."}
          </Row>
          <Row label="OpenCage (OPENCAGE_API_KEY), optional" ok={diag ? (diag.opencage ? true : null) : null}>
            {!diag ? "Checking…" : diag.opencage ? `Configured: ${diag.opencage.length} characters, ending in “${diag.opencage.endsWith}”. The free trial is for testing only.` : "Not set. Add a key from opencagedata.com (2,500 free requests a day, testing only)."}
          </Row>
          <Row label="OpenStreetMap Nominatim (NOMINATIM_ENABLED), optional" ok={diag ? (diag.nominatim ? true : null) : null}>
            {!diag
              ? "Checking…"
              : diag.nominatim
                ? "On. Used only when no other service finds a match, one request a second at most, never for suggestions."
                : "Off. Set NOMINATIM_ENABLED=1 to use it as a last resort. Read its rules first: operations.osmfoundation.org/policies/nominatim"}
          </Row>
          <Row label="Geoapify (GEOAPIFY_API_KEY), optional" ok={diag ? (diag.geoapify ? true : null) : null}>
            {!diag ? "Checking…" : diag.geoapify ? `Configured: ${diag.geoapify.length} characters, ending in “${diag.geoapify.endsWith}”.` : "Not set. Add a key from myprojects.geoapify.com to use Geoapify."}
          </Row>
          <Row label="Mappls (MAPPLS_ACCESS_TOKEN), optional" ok={diag ? (diag.mappls ? true : null) : null}>
            {!diag ? "Checking…" : diag.mappls ? `Configured: ${diag.mappls.length} characters, ending in “${diag.mappls.endsWith}”.` : "Not set. Add a static access key from the Mappls console to use Mappls."}
          </Row>
          <Row label="Google server key (GOOGLE_MAPS_API_KEY), optional" ok={diag ? (diag.serverKey ? true : diag.delhivery || diag.mappls || diag.geoapify || diag.ola || diag.locationiq || diag.tomtom || diag.opencage ? null : false) : null}>
            {!diag
              ? "Checking…"
              : diag.serverKey
                ? `Configured: ${diag.serverKey.length} characters, ending in “${diag.serverKey.endsWith}”.${diag.serverKey.looksLikeGoogleKey ? "" : " It doesn't look like a Google API key (they start with AIza and are 39 characters)."}`
                : diag.delhivery || diag.mappls || diag.geoapify || diag.ola || diag.locationiq || diag.tomtom || diag.opencage
                  ? "Not set, and not needed: your other services handle search, suggestions and addresses."
                  : "Not set. Add GOOGLE_MAPS_API_KEY (or a Delhivery or Mappls key) in Vercel → Settings → Environment Variables, then redeploy."}
          </Row>
          {diag?.checks.map((c) => (
            <Row key={c.label} label={c.label} ok={c.ok}>
              <p>
                Status <code className="rounded bg-neutral-100 px-1">{c.status}</code>
                {c.httpStatus ? ` · HTTP ${c.httpStatus}` : ""} · {c.ms} ms
              </p>
              {c.message && <p className="text-red-700">{c.message}</p>}
              <p>{c.hint}</p>
            </Row>
          ))}
          <Row label="Map" ok={true}>
            {MAP_STYLE === "delhivery"
              ? "Delhivery map tiles, through this server (uses DELHIVERY_MAPS_API_KEY)."
              : MAP_STYLE === "osm"
                ? "Free OpenStreetMap map (OpenFreeMap). No key needed."
                : MAP_STYLE === "google" || (BROWSER_KEY && MAP_STYLE !== "geoapify")
                  ? "Google Map (uses NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY)."
                  : GEOAPIFY_MAP_KEY
                    ? `Geoapify map (uses NEXT_PUBLIC_GEOAPIFY_MAP_KEY, ending in “${GEOAPIFY_MAP_KEY.slice(-4)}”). If the map is blank, check this website is allowed for that key in your Geoapify project.`
                    : "Free OpenStreetMap map (OpenFreeMap). No key needed. Add NEXT_PUBLIC_GEOAPIFY_MAP_KEY to use Geoapify's map."}
          </Row>
          {BROWSER_KEY && (
            <Row label="Maps JavaScript API (in this browser)" ok={js.ok}>
              {js.msg}
            </Row>
          )}
        </ul>

        <section className="space-y-3 text-sm text-neutral-800">
          <h2 className="text-lg font-bold">Fixing common errors</h2>
          <dl className="space-y-3">
            {[
              ["REQUEST_DENIED / PERMISSION_DENIED", "The API isn't enabled, billing is off, or the key's restrictions block it. Enable the API in Google Cloud console → APIs & Services → Library, check Billing, and check the key's restrictions."],
              ["API_KEY_INVALID", "The key is wrong or deleted. Copy it again from APIs & Services → Credentials."],
              ["OVER_QUERY_LIMIT / RESOURCE_EXHAUSTED", "Quota or rate limit reached. Wait, or raise quotas under APIs & Services → Quotas."],
              ["ZERO_RESULTS", "Not an error: Google found no match. Add locality, city or postal code."],
              ["Billing not enabled", "Link a billing account to the project in Google Cloud console → Billing. Google Maps Platform needs billing even within the free usage."],
              ["API not enabled", "Enable Geocoding API, Places API (New) and Maps JavaScript API for the project."],
              ["Key restrictions", "Server key: restrict by API only (Geocoding API, Places API (New)); no website or IP restriction. Browser key: restrict to your website(s) and Maps JavaScript API only."],
              ["Delhivery HTTP 401/403", "The Delhivery token is wrong or expired. Get a current one from the Delhivery Maps portal and update DELHIVERY_MAPS_API_KEY."],
              ["Mappls HTTP 401/403", "The Mappls key is wrong, not allowed for Geocoding, restricted to another IP/domain, or over its daily/hourly limit. Check it in the Mappls console."],
              ["Geoapify HTTP 401/403", "The Geoapify key is wrong or restricted. Copy it from myprojects.geoapify.com → API Keys into GEOAPIFY_API_KEY, without website or IP restrictions."],
              ["Ola Maps HTTP 401/403", "The Ola Maps key is wrong or restricted. Copy the API Key (not the client ID or secret) from maps.olakrutrim.com → Credentials into OLA_MAPS_API_KEY."],
              ["LocationIQ HTTP 401", "The LocationIQ token is wrong, or not active until you confirm your email. Copy it from my.locationiq.com → Access Tokens into LOCATIONIQ_API_KEY."],
              ["TomTom HTTP 403", "The TomTom key is wrong, or the Search API isn't enabled for it. Check developer.tomtom.com → Dashboard → Keys."],
              ["OpenCage HTTP 402", "OpenCage's free 2,500 daily requests are used up. It resets at midnight UTC."],
              ["Nominatim HTTP 403/429", "OpenStreetMap's free server limited this app. Turn NOMINATIM_ENABLED off and rely on your keyed services."],
              ["LocationIQ HTTP 429", "The free plan's limit was hit: 2 requests a second, or 5,000 a day."],
              ["Geoapify HTTP 429", "The free plan's 3,000 daily credits (5 per second) are used up. Wait until tomorrow or upgrade."],
              ["Mappls: no coordinates", "Mappls' geocoding may return a match (eLoc) without latitude/longitude, depending on the plan. Ask Mappls API support to include coordinates."],
            ].map(([t, d]) => (
              <div key={t}>
                <dt className="font-semibold">{t}</dt>
                <dd className="text-neutral-600">{d}</dd>
              </div>
            ))}
          </dl>
          {diag && <p className="text-xs text-neutral-500">Last checked {new Date(diag.checkedAt).toLocaleString()}.</p>}
        </section>
      </main>
    </div>
  );
}
