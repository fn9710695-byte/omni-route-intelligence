# OMNI GeoLocator

Deliver • Earn • Grow

Find coordinates from a typed address or an uploaded location screenshot. Uses **only Google Maps Platform** for geocoding, places and the map. Screenshot text is read by Tesseract OCR running inside the app, so no other provider or key is involved.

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
- **Map:** Google Map with map, satellite and hybrid views and zoom. Drag the pin or tap the map to adjust it. Adjusted points are labelled **Manually adjusted · unverified** and show the nearest Google address.
- **Diagnostics** (`/diagnostics`):
  - Live checks of Geocoding, reverse geocoding, Places Text Search, Places Autocomplete and the Maps JavaScript API in your browser.
  - The HTTP status, Google's status and message, and the fix for each problem.
  - Keys are never shown, only their length and last four characters.

## Keys: why there are two

The spec asks for one Google Maps API key. That works for everything the **server** does. But the **map in the browser** has to load with a key that visitors can see. If it were the same key, anyone could copy it and use your Geocoding and Places quota. Google's own guidance is to use two keys from the **same Google Cloud project**:

| Variable | Used by | Restrict it to |
|---|---|---|
| `GOOGLE_MAPS_API_KEY` | Server only (never sent to the browser) | **API restrictions:** Geocoding API, Places API (New). **No website or IP restriction**: Vercel servers have no fixed IP, and a website restriction blocks server calls. |
| `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` | The map in the browser | **Website restrictions:** `https://your-app.vercel.app/*` (and `http://localhost:3000/*` for local testing). **API restriction:** Maps JavaScript API. |
| `NEXT_PUBLIC_GOOGLE_MAP_ID` (optional) | Map style and draggable markers | A Map ID from Google Cloud console → Map Management. Leave empty to use Google's `DEMO_MAP_ID`, which is fine for testing. |

Without the browser key, everything still works except the map itself.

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
3. Under **Environment Variables**, add `GOOGLE_MAPS_API_KEY`, `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` and, optionally, `NEXT_PUBLIC_GOOGLE_MAP_ID`.
4. Click **Deploy**, then add `https://<your-app>.vercel.app/*` to the browser key's website restrictions.
5. Open `/diagnostics` on the live site.

`vercel.json` runs the server in Mumbai (`bom1`). The screenshot route allows up to 60 s. OCR usually takes about 1 s, plus up to a few seconds on a cold start.

## API routes

| Route | Body | Does |
|---|---|---|
| `POST /api/geocode` | `{ address }` | Geocoding + Places text search, ranked candidates |
| `POST /api/reverse-geocode` | `{ lat, lng }` | Address(es) at a point |
| `POST /api/analyze-screenshot` | multipart `image` | OCR → extraction → Google search |
| `POST /api/places-search` | `{ action: "autocomplete" \| "details" \| "text", … }` | Places API (New) |
| `GET /api/diagnostics` | none | Key status and live Google checks |

Every route validates its input, enforces an 8 s timeout per Google call and a per-IP rate limit, and returns Google errors as errors, never as empty successes. Autocomplete is debounced (300 ms, 3+ characters) and grouped into billing sessions.

## Tests

`npm test` runs 23 tests:
- Extraction of coordinates, links, Plus Codes, postal codes, place names and app detection.
- Error explanations and result ranking.
- **Real OCR on four sample screenshots** (GPS camera, Google Maps place card, shared map link, WhatsApp pin-only), run through the whole pipeline.

## What has and hasn't been tested

- **Tested:** the build, every route without a key and with Google unreachable (clear errors, no fake results), upload validation, OCR and extraction, and the screens on phone and desktop.
- **Not yet tested against Google:** live geocoding, places, autocomplete, reverse geocoding and map rendering. They need your key and internet access to Google. Open `/diagnostics` after adding your keys: it tests each one and names any missing Google Cloud setting.
