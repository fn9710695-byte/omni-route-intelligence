"use client";

// Loads the Maps JavaScript API once, with the browser key (domain-restricted, visible by design).
// The server key is never sent to the browser.

export const BROWSER_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY?.trim() || "";
export const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID?.trim() || "DEMO_MAP_ID";

let loading: Promise<typeof google.maps> | null = null;
let authError: string | null = null;
const authListeners = new Set<(msg: string) => void>();

declare global {
  interface Window {
    __omniMapsReady?: () => void;
    gm_authFailure?: () => void;
  }
}

export function onMapsAuthFailure(fn: (msg: string) => void) {
  authListeners.add(fn);
  if (authError) fn(authError);
  return () => authListeners.delete(fn);
}

export function loadGoogleMaps(): Promise<typeof google.maps> {
  if (!BROWSER_KEY) return Promise.reject(new Error("NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY is not set, so the map can't load."));
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    // Google calls this when the key is rejected (invalid, wrong website, API not enabled, billing).
    window.gm_authFailure = () => {
      authError =
        "Google rejected the browser key. Check that the Maps JavaScript API is enabled, billing is on, and this website is in the key's allowed websites.";
      authListeners.forEach((l) => l(authError!));
    };
    window.__omniMapsReady = () => resolve(google.maps);
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(BROWSER_KEY)}&v=weekly&loading=async&libraries=marker&callback=__omniMapsReady`;
    s.async = true;
    s.onerror = () => {
      loading = null;
      reject(new Error("The Maps JavaScript API script could not be downloaded. Check the network."));
    };
    document.head.appendChild(s);
    setTimeout(() => reject(new Error("The Maps JavaScript API didn't load within 15 seconds.")), 15000);
  });
  return loading;
}
