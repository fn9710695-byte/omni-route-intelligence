# OMNI GeoLocator

Deliver • Earn • Grow

Find coordinates from a typed address or an uploaded location screenshot.

**Where coordinates come from:**
- **Exact, with no service needed:** coordinates, Google Maps links, Plus Codes and **India Post DIGIPINs** that are typed or shown in a screenshot. These are decoded exactly.
- **Geocoding services, all asked in parallel:**
  - **Delhivery Maps** and **Mappls (MapmyIndia)**, the India specialists.
  - **Ola Maps**, built for Indian addresses.
  - **Geoapify**, built on OpenStreetMap data.
  - **LocationIQ**, built on OpenStreetMap data.
  - **TomTom**.
  - **OpenCage** (free trial for testing only).
  - **OpenStreetMap Nominatim** (off by default; last resort only, within its usage policy).
  - **Google Maps Platform** as the backup. Google also powers autocomplete, business search and the map.
  - Each answer is shown with its own evidence. Nothing is averaged.
- **Customer share link (`/share`):** the customer taps once and sends their phone's exact GPS position and DIGIPIN.

Screenshot text is read by Tesseract OCR running inside the app, so no extra service is needed for that.

## What it does

- **Search:** Google Places Autocomplete while you type. Picking a suggestion gets its coordinates from Place Details. Pressing Search runs Google Geocoding plus Places text search (for shop or building names) and lists every match with its own evidence.
- **Screenshot upload** (JPG, JPEG, PNG, WEBP, up to 8 MB). The server checks the real file type, reads the text with OCR, then looks for, in order:
  1. Coordinates printed in the image, such as GPS-camera overlays, decimal or DMS values. These are used exactly and labelled **Screenshot-provided coordinates**. Google is only asked for the nearest address.
  2. Google Maps links, including `maps.app.goo.gl` short links, which are expanded to find the pin.
  3. Plus Codes. Full codes are decoded mathematically; short codes are decoded against the town named in the screenshot.
  4. Otherwise, the address, place name, landmark or postal code, searched with Google.
- **No pretending:** a map with only a pin (and no address, coordinates or link) gives no fake point. It says the exact position can't be read and asks you to search or confirm.
- **Results dashboard:**
  - The address, latitude and longitude.
  - Precision: Google's `location_type`, or *place listing*, or *as shown in the screenshot*.
  - Where the coordinates came from, the place ID and the Google status.
  - The result type and the address components.
  - The evidence behind the result, in plain words. There are no accuracy percentages, no averaging, and agreement between results is never treated as proof.
  - Other matches.
  - Buttons: copy coordinates, copy address, open in Google Maps, get directions, search another location, upload another screenshot.
- **Map:**
  - **Free OpenStreetMap map by default** (OpenFreeMap tiles, no key, no sign-up). It only draws the map; every location still comes from Delhivery, Mappls, Google or the screenshot.
  - **Geoapify's map** when `NEXT_PUBLIC_GEOAPIFY_MAP_KEY` is set.
  - **Delhivery's map tiles** with `NEXT_PUBLIC_MAP_STYLE=delhivery`. The server fetches them with your Delhivery token, so it stays hidden. The tile size used is 256 px; this setting hasn't been tested live yet.
  - **A Google Map** (with map, satellite and hybrid views) if you set a Google browser key.
  - On every map: drag the pin or tap the map to adjust it. Adjusted points are labelled **Manually adjusted · unverified** and show the nearest Google address.
- **Diagnostics** (`/diagnostics`):
  - Live checks of Geocoding, reverse geocoding, Places Text Search, Places Autocomplete and the Maps JavaScript API in your browser.
  - The HTTP status, Google's status and message, and the fix for each problem.
  - Keys are never shown, only their length and last four characters.

## Keys

Add **at least one** geocoding key. More keys give more independent answers.

| Variable | Service | Where to get it |
|---|---|---|
| `DELHIVERY_MAPS_API_KEY` | Delhivery geocoding (tried first), suggestions while typing, and addresses for exact points | Delhivery Maps developer portal (delhivery.com/maps). Paste only the token, without `Bearer`. Tokens from the website's test page are temporary; ask Delhivery for a production token. |
| `OLA_MAPS_API_KEY` | Ola Maps geocoding, suggestions and addresses | maps.olakrutrim.com → sign up → create a project → Credentials → API Key. Free: 100,000 requests per API each month. |
| `LOCATIONIQ_API_KEY` | LocationIQ geocoding, suggestions and addresses | my.locationiq.com → Access Tokens. Free: 5,000 requests a day, 2 a second; free-plan use needs the visible "Search by LocationIQ.com" link, which the app shows. |
| `TOMTOM_API_KEY` | TomTom geocoding, suggestions and addresses | developer.tomtom.com → Dashboard → Keys. Free: 20,000 geocoding and 20,000 reverse geocoding requests a month. |
| `OPENCAGE_API_KEY` | OpenCage geocoding and addresses | opencagedata.com → Dashboard. Free trial: 2,500 a day, 1 a second, testing only. |
| `NOMINATIM_ENABLED` | `1` to use OpenStreetMap Nominatim as a last resort | No key. Follow https://operations.osmfoundation.org/policies/nominatim: 1 request a second at most for the whole app, no autocomplete, no bulk use, OpenStreetMap attribution. The app enforces the rate, caches answers, and never uses it for suggestions. Set `NOMINATIM_CONTACT` to your site or email. |
| `GEOAPIFY_API_KEY` | Geoapify geocoding, suggestions and addresses (after Delhivery) | myprojects.geoapify.com → create a project → API Keys. Free plan: 3,000 requests a day, 5 a second; production use on the free plan needs the visible "Powered by Geoapify" link, which the app shows next to Geoapify results and suggestions. Don't add website or IP restrictions to this server key. |
| `MAPPLS_ACCESS_TOKEN` | Mappls geocoding | Mappls console (about.mappls.com/api). Use a static access key that allows Geocoding. Don't restrict it to an IP, because Vercel's IPs change. |
| `GOOGLE_MAPS_API_KEY` | Google Geocoding + Places (backup, autocomplete, business names) | Google Cloud console (see below) |
| `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` | Optional Google Map | Google Cloud console (see below). Without it, the free OpenStreetMap map is used. |
| `NEXT_PUBLIC_GEOAPIFY_MAP_KEY` | Optional Geoapify map (osm-bright style) | myprojects.geoapify.com → API Keys. This key is sent to the browser, so use a separate key from `GEOAPIFY_API_KEY`, and restrict it to your website if your Geoapify project offers that. The map shows Geoapify's required credit. |
| `NEXT_PUBLIC_MAP_STYLE` | Optional: choose the map (`geoapify` is also accepted) | `osm` (free OpenStreetMap), `delhivery` (Delhivery tiles through this server, using your Delhivery token) or `google` |

**About Mappls coordinates:** the public Mappls REST docs show geocoding returning an `eLoc` place code and a match level, but no latitude/longitude, while Mappls' SDK docs do show coordinates. The app reads coordinates whenever Mappls includes them. If your plan doesn't include them, matches are listed as notes instead of being placed on the map, and `/diagnostics` shows **OK_BUT_NO_COORDINATES**. In that case, ask Mappls API support (apisupport@mappls.com) to enable coordinates.

**How answers are ranked:** by each answer's own evidence. Strong evidence means:
- a Google business listing whose name matches;
- a Delhivery result with an error radius of 50 m or less;
- a Mappls match at house-number, building or named-place level;
- a Geoapify building or named-place match with confidence 0.8 or higher;
- a Google ROOFTOP result.

Ties go to Delhivery, then Ola Maps, Mappls, Geoapify, TomTom, LocationIQ, OpenCage, Nominatim and finally Google. No coordinates are ever averaged.

## Running without Google (Delhivery + Geoapify)

Google is optional. With `DELHIVERY_MAPS_API_KEY` and `GEOAPIFY_API_KEY` set:
- address search asks Delhivery and Geoapify together, each answer with its own evidence;
- suggestions while typing come from the first service that answers: Delhivery, Ola Maps, Geoapify, LocationIQ, then TomTom (never Nominatim, whose rules forbid it);
- the address for exact points (DIGIPIN, GPS screenshots, a moved pin) comes from Delhivery, then Geoapify;
- the map is the free OpenStreetMap map, or Delhivery's tiles.

To switch Google off, delete `GOOGLE_MAPS_API_KEY` and `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` in Vercel and redeploy. The **Open in Google Maps** and **Get directions** buttons are ordinary links that open the Google Maps app for navigation; they don't use a Google key.

## DIGIPIN

DIGIPIN is India Post's national grid: a 10-character code names a cell about 4 m × 4 m anywhere in India.
- `src/lib/geo/digipin.ts` is a port of India Post's official open-source code. The tests check it against the official implementation (Apache 2.0, included in `tests/reference`).
- Every result shows its DIGIPIN.
- Typing or uploading a DIGIPIN gives the exact cell. Both the continuous form (`4T396F42L7`) and the hyphenated form (`4T3-96F-42L7`) work.

## Google keys: why there are two

The spec asks for one Google Maps API key. That works for everything the **server** does. But the **map in the browser** has to load with a key that visitors can see. If it were the same key, anyone could copy it and use your Geocoding and Places quota. Google's own guidance is to use two keys from the **same Google Cloud project**:

| Variable | Used by | Restrict it to |
|---|---|---|
| `GOOGLE_MAPS_API_KEY` | Server only (never sent to the browser) | **API restrictions:** Geocoding API, Places API (New). **No website or IP restriction**: Vercel servers have no fixed IP, and a website restriction blocks server calls. |
| `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` | The map in the browser | **Website restrictions:** `https://your-app.vercel.app/*` (and `http://localhost:3000/*` for local testing). **API restriction:** Maps JavaScript API. |
| `NEXT_PUBLIC_GOOGLE_MAP_ID` (optional) | Map style and draggable markers | A Map ID from Google Cloud console → Map Management. Leave empty to use Google's `DEMO_MAP_ID`, which is fine for testing. |

Without the browser key, the app uses the free OpenStreetMap map instead.

## Google Cloud setup (once)

1. Go to console.cloud.google.com and create or choose a project.
2. Open **Billing** and link a billing account. Google Maps Platform needs billing even within the free usage.
3. Open **APIs & Services → Library** and enable:
   - **Geocoding API**
   - **Places API (New)** (not the legacy Places API)
   - **Maps JavaScript API**
4. Open **APIs & Services → Credentials**, create two API keys and restrict them as in the table above.

## Run it on your computer

Needs Node.js 20 or later.

```bash
npm install
cp .env.example .env.local   # then open .env.local and paste your keys
npm run dev
```

Open http://localhost:3000, then http://localhost:3000/diagnostics to confirm every check is green. Keep keys only in `.env.local`, which git ignores. Never paste them into chats, issues or code.

## Deploy to Vercel

1. Push this folder to a GitHub repository.
2. On vercel.com, choose **Add New → Project** and import the repository. Next.js is detected automatically.
3. Under **Environment Variables**, add your keys: any of `DELHIVERY_MAPS_API_KEY`, `MAPPLS_ACCESS_TOKEN` and `GOOGLE_MAPS_API_KEY`, plus `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` for the map and, optionally, `NEXT_PUBLIC_GOOGLE_MAP_ID`.
4. Click **Deploy**, then add `https://<your-app>.vercel.app/*` to the browser key's website restrictions.
5. Open `/diagnostics` on the live site.

`vercel.json` runs the server in Mumbai (`bom1`). The screenshot route allows up to 60 s. OCR usually takes about 1 s, plus up to a few seconds on a cold start.

## Customer location link

When a result isn't strong, the dashboard shows **Ask customer for exact location**. It sends the customer a WhatsApp message with a link to `/share` on your site. There:
1. The customer taps **Share my location** and the browser asks their permission.
2. The page waits for an accurate GPS fix (±20 m or better, up to 25 s).
3. The customer sends back a Google Maps link and their DIGIPIN.

Paste either into Search and you get the exact point. The page stores nothing.

## API routes

| Route | Body | Does |
|---|---|---|
| `POST /api/geocode` | `{ address }` | Exact decode of typed coordinates, links, Plus Codes and DIGIPINs; otherwise Delhivery + Mappls + Google in parallel, ranked by evidence |
| `POST /api/reverse-geocode` | `{ lat, lng }` | Address(es) at a point |
| `POST /api/analyze-screenshot` | multipart `image` | OCR → extraction → Google search |
| `POST /api/places-search` | `{ action: "autocomplete" \| "details" \| "text", … }` | Places API (New) |
| `GET /api/diagnostics` | none | Key status and live checks of Delhivery, Mappls and Google |

Every route validates its input, enforces an 8 s timeout per Google call and a per-IP rate limit, and returns Google errors as errors, never as empty successes. Autocomplete is debounced (300 ms, 3+ characters) and grouped into billing sessions.

## Tests

`npm test` runs 52 tests, including:
- Extraction of coordinates, links, Plus Codes, postal codes, place names and app detection.
- Error explanations and result ranking.
- DIGIPIN checked against India Post's official code.
- Delhivery, Geoapify and Mappls handling, using their documented response formats.
- **Real OCR on four sample screenshots** (GPS camera, Google Maps place card, shared map link, WhatsApp pin-only), run through the whole pipeline.

## What has and hasn't been tested

- **Tested:** the build, every route without a key and with Google unreachable (clear errors, no fake results), upload validation, OCR and extraction, and the screens on phone and desktop.
- **Not yet tested against the live services:** Delhivery, Geoapify, Mappls, Google geocoding, places, autocomplete, reverse geocoding and map rendering. They need your keys and internet access to those services. Open `/diagnostics` after adding your keys: it tests each service and names what to fix.
