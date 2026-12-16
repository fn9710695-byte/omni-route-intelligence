// Turns Google Maps Platform error responses into plain explanations and fixes.

export type GoogleApi =
  | "geocoding"
  | "reverse-geocoding"
  | "places-autocomplete"
  | "places-text-search"
  | "place-details"
  | "maps-javascript"
  | "delhivery-geocode"
  | "delhivery-reverse"
  | "delhivery-autosuggest"
  | "mappls-geocode"
  | "geoapify-geocode"
  | "geoapify-reverse"
  | "geoapify-autocomplete"
  | "ola-geocode"
  | "ola-reverse"
  | "ola-autocomplete"
  | "locationiq-geocode"
  | "locationiq-reverse"
  | "locationiq-autocomplete"
  | "tomtom-geocode"
  | "tomtom-reverse"
  | "tomtom-autocomplete"
  | "opencage-geocode"
  | "opencage-reverse"
  | "nominatim-geocode"
  | "nominatim-reverse";

export const API_LABEL: Record<GoogleApi, string> = {
  geocoding: "Geocoding API",
  "reverse-geocoding": "Geocoding API (reverse)",
  "places-autocomplete": "Places API (New): Autocomplete",
  "places-text-search": "Places API (New): Text Search",
  "place-details": "Places API (New): Place Details",
  "maps-javascript": "Maps JavaScript API",
  "delhivery-geocode": "Delhivery Maps: Geocoding",
  "delhivery-reverse": "Delhivery Maps: Reverse Geocoding",
  "delhivery-autosuggest": "Delhivery Maps: Autosuggest",
  "mappls-geocode": "Mappls (MapmyIndia): Geocoding",
  "geoapify-geocode": "Geoapify: Geocoding",
  "geoapify-reverse": "Geoapify: Reverse Geocoding",
  "geoapify-autocomplete": "Geoapify: Address Autocomplete",
  "ola-geocode": "Ola Maps: Geocoding",
  "ola-reverse": "Ola Maps: Reverse Geocoding",
  "ola-autocomplete": "Ola Maps: Autocomplete",
  "locationiq-geocode": "LocationIQ: Geocoding",
  "locationiq-reverse": "LocationIQ: Reverse Geocoding",
  "locationiq-autocomplete": "LocationIQ: Autocomplete",
  "tomtom-geocode": "TomTom: Geocoding",
  "tomtom-reverse": "TomTom: Reverse Geocoding",
  "tomtom-autocomplete": "TomTom: Search suggestions",
  "opencage-geocode": "OpenCage: Geocoding",
  "opencage-reverse": "OpenCage: Reverse Geocoding",
  "nominatim-geocode": "OpenStreetMap Nominatim: Search",
  "nominatim-reverse": "OpenStreetMap Nominatim: Reverse",
};

/** Name of the API to enable in Google Cloud console for each call. */
const ENABLE_NAME: Record<GoogleApi, string> = {
  geocoding: "Geocoding API",
  "reverse-geocoding": "Geocoding API",
  "places-autocomplete": "Places API (New)",
  "places-text-search": "Places API (New)",
  "place-details": "Places API (New)",
  "maps-javascript": "Maps JavaScript API",
  "delhivery-geocode": "Delhivery Maps Geocoding API",
  "delhivery-reverse": "Delhivery Maps Reverse Geocoding API",
  "delhivery-autosuggest": "Delhivery Maps Autosuggest API",
  "mappls-geocode": "Mappls Geocoding API",
  "geoapify-geocode": "Geoapify Geocoding API",
  "geoapify-reverse": "Geoapify Geocoding API",
  "geoapify-autocomplete": "Geoapify Address Autocomplete API",
  "ola-geocode": "Ola Maps Geocoding API",
  "ola-reverse": "Ola Maps Reverse Geocoding API",
  "ola-autocomplete": "Ola Maps Autocomplete API",
  "locationiq-geocode": "LocationIQ Geocoding API",
  "locationiq-reverse": "LocationIQ Reverse Geocoding API",
  "locationiq-autocomplete": "LocationIQ Autocomplete API",
  "tomtom-geocode": "TomTom Geocoding API",
  "tomtom-reverse": "TomTom Reverse Geocoding API",
  "tomtom-autocomplete": "TomTom Search API",
  "opencage-geocode": "OpenCage Geocoding API",
  "opencage-reverse": "OpenCage Geocoding API",
  "nominatim-geocode": "Nominatim",
  "nominatim-reverse": "Nominatim",
};

export class GoogleApiError extends Error {
  constructor(
    public api: GoogleApi,
    /** Google status, e.g. REQUEST_DENIED, OVER_QUERY_LIMIT, PERMISSION_DENIED, TIMEOUT, NETWORK_ERROR. */
    public status: string,
    public googleMessage: string,
    public httpStatus: number | null,
    public hint: string,
  ) {
    super(`${API_LABEL[api]}: ${status}${googleMessage ? ` – ${googleMessage}` : ""}`);
    this.name = "GoogleApiError";
  }

  toJSON() {
    return {
      api: this.api,
      apiLabel: API_LABEL[this.api],
      status: this.status,
      message: this.googleMessage,
      httpStatus: this.httpStatus,
      hint: this.hint,
    };
  }
}

/** Work out what went wrong and how to fix it, from Google's status, message and error reason. */
export function explainGoogleError(api: GoogleApi, status: string, message = "", reason = ""): string {
  const m = `${message} ${reason}`.toLowerCase();
  const enable = ENABLE_NAME[api];

  if (api.startsWith("delhivery-")) return explainIndiaProvider("delhivery", status, m);
  if (api === "mappls-geocode") return explainIndiaProvider("mappls", status, m);
  if (api.startsWith("geoapify-")) return explainGeoapify(status, m);
  if (api.startsWith("ola-")) return explainOla(status, m);
  if (api.startsWith("locationiq-")) return explainLocationIq(status, m);
  if (api.startsWith("tomtom-")) return explainSimple("TomTom", "TOMTOM_API_KEY", "developer.tomtom.com → Dashboard → Keys", "20,000 geocoding and 20,000 reverse geocoding requests a month", status, m);
  if (api.startsWith("opencage-")) {
    if (status === "HTTP_402") return "OpenCage's free daily quota (2,500 requests) is used up. It resets at midnight UTC. Note the free trial is for testing only.";
    return explainSimple("OpenCage", "OPENCAGE_API_KEY", "opencagedata.com → Dashboard → Geocoding API", "2,500 requests a day, 1 a second", status, m);
  }
  if (api.startsWith("nominatim-")) {
    if (status === "HTTP_403" || status === "HTTP_429") {
      return "Nominatim's public server refused or slowed this app (its limit is 1 request a second for the whole app, and heavy use isn't allowed). Rely on your keyed services, or set NOMINATIM_ENABLED to off.";
    }
    if (status === "TIMEOUT" || status === "NETWORK_ERROR") return "Couldn't reach Nominatim. Your other services still answer.";
    return "Unexpected response from Nominatim. Your other services still answer.";
  }

  if (status === "MISSING_KEY") {
    return "GOOGLE_MAPS_API_KEY is not set. Add it in Vercel → Project → Settings → Environment Variables (or in .env.local for local development) and redeploy.";
  }
  if (m.includes("billing")) {
    return "Billing is not enabled on the Google Cloud project for this key. Open Google Cloud console → Billing, link a billing account to the project, then try again.";
  }
  if (m.includes("api_key_invalid") || m.includes("api key not valid") || m.includes("provided api key is invalid") || m.includes("invalid api key")) {
    return "The API key is invalid. Copy the key again from Google Cloud console → APIs & Services → Credentials and update GOOGLE_MAPS_API_KEY.";
  }
  if (m.includes("referer") || m.includes("referrer") || m.includes("http_referrer_blocked")) {
    return "The key has a website (HTTP referrer) restriction, which blocks server requests. Use a separate server key with no website restriction, limited by API instead (see README → Keys).";
  }
  if (m.includes("ip address") || m.includes("ip_address_blocked")) {
    return "The key has an IP address restriction that doesn't include this server. Vercel servers don't have fixed IPs, so restrict the server key by API instead of by IP.";
  }
  if (
    m.includes("not authorized to use this api") ||
    m.includes("not activated") ||
    m.includes("service_disabled") ||
    m.includes("has not been used in project") ||
    m.includes("is disabled") ||
    m.includes("api_key_service_blocked") ||
    m.includes("blocked")
  ) {
    return `${enable} is not enabled for this key. In Google Cloud console → APIs & Services → Library, enable "${enable}". If the key has API restrictions, also add ${enable} to the key's allowed APIs.`;
  }
  switch (status) {
    case "REQUEST_DENIED":
    case "PERMISSION_DENIED":
      return `Google refused the request. Check that "${enable}" is enabled, billing is on, and the key's restrictions allow it.`;
    case "OVER_QUERY_LIMIT":
    case "RESOURCE_EXHAUSTED":
      return "The key is over its quota or rate limit. Wait a minute, or raise the quota in Google Cloud console → APIs & Services → Quotas.";
    case "OVER_DAILY_LIMIT":
      return "The daily limit was reached, or billing/the key has a problem. Check billing and quotas in Google Cloud console.";
    case "INVALID_REQUEST":
    case "INVALID_ARGUMENT":
      return "Google said the request was invalid. This is a bug in the request; check the server log.";
    case "ZERO_RESULTS":
      return "Google found no match. Add a locality, city or postal code, or try the business name.";
    case "TIMEOUT":
      return "Google didn't respond in time. Check the network and try again.";
    case "NETWORK_ERROR":
      return "The server couldn't reach Google. Check outbound internet access from the server.";
    case "UNKNOWN_ERROR":
      return "Google had a temporary problem. Try again.";
    default:
      return "Unexpected response from Google. See the message for details.";
  }
}

/** Delhivery and Mappls report problems through HTTP status codes. */
function explainIndiaProvider(provider: "delhivery" | "mappls", status: string, m: string): string {
  const name = provider === "delhivery" ? "Delhivery Maps" : "Mappls";
  const envVar = provider === "delhivery" ? "DELHIVERY_MAPS_API_KEY" : "MAPPLS_ACCESS_TOKEN";
  if (status === "TIMEOUT") return `${name} didn't respond in time. Try again; the other services still answer.`;
  if (status === "NETWORK_ERROR") return `The server couldn't reach ${name}. Check outbound internet access.`;
  if (provider === "delhivery") {
    // Delhivery's gateway explains 401s with one of three details (per its API spec).
    if (m.includes("expired")) {
      return `Delhivery says the token has expired. Get a new token from the Delhivery Maps portal, put it in ${envVar}, and redeploy. Tokens from the website's test page last about a day; ask Delhivery for a long-lived production token.`;
    }
    if (m.includes("missing or invalid authorization")) {
      return `Delhivery says the token is missing or badly formatted. In ${envVar}, paste only the token (the long text starting with eyJ that has two dots in it), with no quotes, spaces or the word Bearer, then redeploy.`;
    }
    if (m.includes("invalid token")) {
      return `Delhivery doesn't accept this token. Check you copied the whole token into ${envVar} (it's long, starts with eyJ and has two dots). If it came from the website's "Run" test page, it may only work there: ask Delhivery for a production API token.`;
    }
    if (status === "HTTP_429") {
      return "Delhivery's daily limit was reached (its public gateway allows 50 requests per 24 hours per user). Wait for the limit to reset, or ask Delhivery for a higher limit.";
    }
  }
  if (status === "HTTP_401" || status === "HTTP_403" || m.includes("unauthor") || m.includes("forbidden") || m.includes("token")) {
    return provider === "mappls"
      ? `Mappls refused the key. Check ${envVar} in the Mappls console: the key must be active, allowed for Geocoding, and not restricted to an IP or domain that excludes this server. A 403 can also mean the daily/hourly limit was reached.`
      : `Delhivery refused the token. In ${envVar}, paste only the token itself (the long text starting with eyJ), without the word Bearer. Tokens from the website's "Run" test page are temporary (about 24 hours) and may only work on that page. Ask Delhivery for a production API token.`;
  }
  if (status === "HTTP_429") return `${name} rate limit reached. Wait a minute and try again.`;
  if (status === "HTTP_400") return `${name} said the request was invalid. Check the address text.`;
  if (status.startsWith("HTTP_5")) return `${name} had a server problem or is under maintenance. Try again later; the other services still answer.`;
  return `Unexpected response from ${name}.`;
}

function explainSimple(name: string, envVar: string, where: string, free: string, status: string, m: string): string {
  if (status === "TIMEOUT") return `${name} didn't respond in time. Try again; the other services still answer.`;
  if (status === "NETWORK_ERROR") return `The server couldn't reach ${name}. Check outbound internet access.`;
  if (status === "HTTP_401" || status === "HTTP_403" || m.includes("key")) return `${name} refused the key. Copy it from ${where} into ${envVar}, then redeploy.`;
  if (status === "HTTP_429") return `${name}'s free limit was reached (${free}). Wait, then try again.`;
  if (status === "HTTP_400") return `${name} said the request was invalid. Check the address text.`;
  if (status.startsWith("HTTP_5")) return `${name} had a server problem. Try again later; the other services still answer.`;
  return `Unexpected response from ${name}.`;
}

function explainOla(status: string, m: string): string {
  if (status === "TIMEOUT") return "Ola Maps didn't respond in time. Try again; the other services still answer.";
  if (status === "NETWORK_ERROR") return "The server couldn't reach Ola Maps. Check outbound internet access.";
  if (status === "HTTP_401" || status === "HTTP_403" || m.includes("api key") || m.includes("unauthor")) {
    return "Ola Maps refused the key. In maps.olakrutrim.com → your project → Credentials, copy the API Key (not the client ID or secret) into OLA_MAPS_API_KEY, then redeploy. Remove any website or IP restriction from this server key.";
  }
  if (status === "HTTP_429") return "Ola Maps' rate limit or free monthly allowance (100,000 requests per API) was reached. Wait, or raise the limit in the Ola Maps console.";
  if (status === "HTTP_400") return "Ola Maps said the request was invalid. Check the address text.";
  if (status.startsWith("HTTP_5")) return "Ola Maps had a server problem. Try again later; the other services still answer.";
  return "Unexpected response from Ola Maps.";
}

function explainLocationIq(status: string, m: string): string {
  if (status === "TIMEOUT") return "LocationIQ didn't respond in time. Try again; the other services still answer.";
  if (status === "NETWORK_ERROR") return "The server couldn't reach LocationIQ. Check outbound internet access.";
  if (m.includes("not active")) return "LocationIQ says this token isn't active yet. Confirm your email from LocationIQ's sign-up message, then try again.";
  if (status === "HTTP_401" || status === "HTTP_403" || m.includes("invalid key")) {
    return "LocationIQ refused the token. Copy the Access Token from my.locationiq.com → Access Tokens into LOCATIONIQ_API_KEY, then redeploy.";
  }
  if (status === "HTTP_429") {
    if (m.includes("day")) return "LocationIQ's free daily limit (5,000 requests) is used up. It resets tomorrow.";
    return "LocationIQ's per-second limit (2 a second on the free plan) was hit. Try again in a moment.";
  }
  if (status === "HTTP_400") return "LocationIQ said the request was invalid. Check the address text.";
  if (status.startsWith("HTTP_5")) return "LocationIQ had a server problem. Try again later; the other services still answer.";
  return "Unexpected response from LocationIQ.";
}

function explainGeoapify(status: string, m: string): string {
  if (status === "TIMEOUT") return "Geoapify didn't respond in time. Try again; Delhivery still answers.";
  if (status === "NETWORK_ERROR") return "The server couldn't reach Geoapify. Check outbound internet access.";
  if (status === "HTTP_401" || status === "HTTP_403" || m.includes("api key") || m.includes("apikey")) {
    return "Geoapify refused the key. Copy it again from myprojects.geoapify.com → your project → API Keys into GEOAPIFY_API_KEY. If the key has an allowed-websites or IP restriction, remove it for this server key.";
  }
  if (status === "HTTP_429") return "Geoapify's daily credits or rate limit (free plan: 3,000 a day, 5 a second) were used up. Wait, or upgrade the plan.";
  if (status === "HTTP_400") return "Geoapify said the request was invalid. Check the address text.";
  if (status.startsWith("HTTP_5")) return "Geoapify had a server problem. Try again later; Delhivery still answers.";
  return "Unexpected response from Geoapify.";
}
