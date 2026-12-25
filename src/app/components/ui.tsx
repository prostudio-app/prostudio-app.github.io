import { useEffect, useState, type ReactNode } from "react";

export function TopBar({ title, back, right }: { title: ReactNode; back?: string; right?: ReactNode }) {
  return (
    <header className="safe-top sticky top-0 z-20 border-b border-line/60 bg-ink/70 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-2xl items-center gap-2 px-3">
        {back ? (
          <a href={back} aria-label="Back" className="grid h-10 w-10 place-items-center rounded-full text-2xl text-fg active:bg-panel2">‹</a>
        ) : (
          <img src="./icons/icon-192.png" alt="" className="ml-1 h-7 w-7 rounded-lg" />
        )}
        <div className="min-w-0 flex-1 truncate text-[17px] font-semibold">{title}</div>
        {right}
      </div>
    </header>
  );
}

export function Button({ children, onClick, disabled, kind = "plain", className = "", type = "button", "data-testid": testId }: {
  children: ReactNode; onClick?: () => void; disabled?: boolean; kind?: "primary" | "plain" | "danger"; className?: string; type?: "button" | "submit"; "data-testid"?: string;
}) {
  const look = kind === "primary" ? "grad text-white shadow-[0_10px_30px_rgba(123,92,214,.45)]" : kind === "danger" ? "border border-bad/40 text-bad" : "border border-line bg-panel2 text-fg";
  return (
    <button type={type} onClick={onClick} disabled={disabled} data-testid={testId}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-5 text-[15px] font-semibold transition active:scale-[.98] disabled:opacity-40 disabled:shadow-none ${look} ${className}`}>
      {children}
    </button>
  );
}

/** Shows a stored Blob (thumbnail) as an image and frees the object URL when unmounted. */
export function BlobImage({ blob, alt = "", className = "" }: { blob: Blob | null; alt?: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) { setUrl(null); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? <img src={url} alt={alt} className={className} draggable={false} /> : <div className={`bg-panel2 ${className}`} />;
}

export function Card({ children, className = "", "data-testid": testId }: { children: ReactNode; className?: string; "data-testid"?: string }) {
  return <section className={`glass rounded-3xl p-4 ${className}`} data-testid={testId}>{children}</section>;
}

/** A row of choice chips (one selected). */
export function Chips<T extends string | number>({ options, value, onChange, label, testId }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label?: string; testId?: string;
}) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label={label} data-testid={testId}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" className="chip" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Total-length choices shared by the template and edit screens. */
export const DURATION_CHOICES: { value: number; label: string }[] = [
  { value: 0, label: "Auto" }, { value: 15000, label: "15s" }, { value: 30000, label: "30s" }, { value: 45000, label: "45s" },
  { value: 60000, label: "60s" }, { value: 90000, label: "90s" }, { value: 120000, label: "2 min" }, { value: -1, label: "Custom" },
];

/** Duration picker: chips plus a custom seconds field. `value` is ms, null = template decides. */
export function DurationPicker({ value, onChange }: { value: number | null | undefined; onChange: (ms: number | null) => void }) {
  const preset = DURATION_CHOICES.some((d) => d.value === (value ?? 0)) ? value ?? 0 : -1;
  const [custom, setCustom] = useState(preset === -1 && value ? String(Math.round(value / 1000)) : "");
  return (
    <div className="space-y-2" data-testid="duration">
      <Chips options={DURATION_CHOICES} value={preset} label="Total length" onChange={(v) => {
        if (v === -1) { setCustom(custom || "40"); onChange((Number(custom) || 40) * 1000); }
        else onChange(v ? v : null);
      }} />
      {preset === -1 && (
        <label className="flex items-center gap-2 text-sm text-muted">Custom length
          <input type="number" min={5} max={600} inputMode="numeric" value={custom} data-testid="duration-custom"
            onChange={(e) => setCustom(e.target.value)} onBlur={() => { const s = Math.max(5, Math.min(600, Number(custom) || 40)); setCustom(String(s)); onChange(s * 1000); }}
            className="w-20 rounded-xl border border-line bg-panel2 px-3 py-2 text-fg" /> seconds
        </label>
      )}
    </div>
  );
}
