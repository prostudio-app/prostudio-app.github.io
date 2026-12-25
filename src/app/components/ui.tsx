import { useEffect, useState, type ReactNode } from "react";

export function TopBar({ title, back, right }: { title: ReactNode; back?: string; right?: ReactNode }) {
  return (
    <header className="safe-top sticky top-0 z-20 border-b border-line bg-ink/85 backdrop-blur-xl">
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
  const look = kind === "primary" ? "grad text-white shadow-[0_8px_24px_rgba(124,92,255,.35)]" : kind === "danger" ? "border border-bad/40 text-bad" : "border border-line bg-panel2 text-fg";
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
  return <section className={`rounded-3xl border border-line bg-panel p-4 ${className}`} data-testid={testId}>{children}</section>;
}
