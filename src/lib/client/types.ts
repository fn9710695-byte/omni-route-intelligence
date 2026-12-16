import type { LocationResult } from "@/lib/result";
export type { LocationResult };

export interface GoogleErr {
  api: string;
  apiLabel: string;
  status: string;
  message: string;
  httpStatus: number | null;
  hint: string;
}

export interface ScreenshotInfo {
  ocrText: string;
  queries: string[];
  steps: string[];
  warnings: string[];
  apps: string[];
  looksLikeMapScreen: boolean;
}

export interface Outcome {
  kind: "search" | "screenshot" | "suggestion";
  primary: LocationResult | null;
  alternatives: LocationResult[];
  googleErrors: GoogleErr[];
  notes?: string[];
  screenshot?: ScreenshotInfo;
  status: string;
  /** What the user searched or uploaded, for the empty/no-result message. */
  label: string;
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "The server sent an unreadable reply." }));
  if (!r.ok) throw Object.assign(new Error(j.error ?? `Request failed (${r.status})`), { google: j.google as GoogleErr | undefined, code: j.code });
  return j as T;
}
