/** "0:07", "1:05", "1:02:03" from milliseconds. */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return (h ? `${h}:` : "") + `${mm}:${String(sec).padStart(2, "0")}`;
}

/** "Portrait", "Landscape" or "Square" (within 2 %). */
export function orientationOf(width: number, height: number): "Portrait" | "Landscape" | "Square" {
  if (!width || !height) return "Square";
  const r = width / height;
  if (Math.abs(r - 1) < 0.02) return "Square";
  return r < 1 ? "Portrait" : "Landscape";
}

/** "820 KB", "12.4 MB". */
export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
