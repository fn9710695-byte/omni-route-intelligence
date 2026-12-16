import { delhiveryKey } from "@/lib/providers/delhivery";
import { limited } from "@/lib/server/http";

export const runtime = "nodejs";

// Proxies Delhivery's raster tiles so the Delhivery token stays on the server.
//   GET https://gateway-maps-pub-int.delhivery.com/raster_tiles/india/{size}/{z}/{x}/{y}.webp  (Bearer token)
// Zoom 0–20, XYZ slippy-map numbering, WebP images.
const BASE = "https://gateway-maps-pub-int.delhivery.com/raster_tiles/india/256";

export async function GET(req: Request, ctx: { params: Promise<{ z: string; x: string; y: string }> }) {
  const tooMany = limited(req, "tiles", 900);
  if (tooMany) return tooMany;
  const key = delhiveryKey();
  if (!key) return new Response("Delhivery tiles are not configured", { status: 503 });

  const p = await ctx.params;
  const z = Number(p.z);
  const x = Number(p.x);
  const y = Number(String(p.y).replace(/\.webp$/, ""));
  const max = 2 ** z;
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 20 || x < 0 || y < 0 || x >= max || y >= max) {
    return new Response("Bad tile", { status: 400 });
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`${BASE}/${z}/${x}/${y}.webp`, { headers: { Authorization: `Bearer ${key}` }, signal: ctrl.signal });
    if (!r.ok) return new Response(`Delhivery tile error ${r.status}`, { status: r.status === 404 ? 404 : 502 });
    return new Response(r.body, {
      status: 200,
      headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=3600, s-maxage=86400" },
    });
  } catch {
    return new Response("Delhivery tiles didn't respond", { status: 504 });
  } finally {
    clearTimeout(t);
  }
}
