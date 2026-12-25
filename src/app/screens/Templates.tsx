import { useEffect, useMemo, useRef, useState } from "react";
import type { MediaItem, Project } from "../../core/storage/projects";
import { DEMO_TEMPLATES, TEMPLATES } from "../../core/templates/library";
import { CATEGORIES } from "../../core/templates/families";
import type { TemplateDef } from "../../core/templates/schema";
import { store } from "../store";
import { href, navigate } from "../router";
import { Button, TopBar } from "../components/ui";
import { TemplatePreview } from "../components/TemplatePreview";
import { defaultOutro, generateEdit, usableMedia } from "../edit";

export function TemplatesScreen({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("featured");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let urls: string[] = [];
    let alive = true;
    (async () => {
      const p = await store.getProject(id);
      if (!p) { navigate({ name: "home" }); return; }
      const m = await store.listMedia(id);
      setProject(p); setMedia(m);
      const ranked = [...m].sort((a, b) => (b.analysis?.quality ?? 0) - (a.analysis?.quality ?? 0)).slice(0, 8);
      const blobs = await Promise.all(ranked.map((x) => store.getThumbnail(x.id)));
      if (!alive) return; // left the screen meanwhile: don't create URLs nobody will free
      urls = blobs.filter((b): b is Blob => !!b).map((b) => URL.createObjectURL(b));
      setThumbs(urls);
    })().catch((e) => setError((e as Error).message));
    return () => { alive = false; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [id]);

  const choose = async (templateId: string) => {
    if (!project) return;
    setBusy(templateId); setError(null);
    try {
      const prev = project.edit;
      await generateEdit(project, media, {
        templateId, seed: 1, pins: {}, includeAll: prev?.includeAll ?? false,
        // a renamed project gives its name as the title; the automatic "Video · date" name does not
        title: prev?.title ?? (project.name.startsWith("Video · ") ? "Highlights" : project.name), outro: prev?.outro ?? defaultOutro(),
      });
      navigate({ name: "edit", id });
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  // what the media is mostly about → which categories to recommend
  const recommended = useMemo(() => {
    const count = (c: string) => media.filter((m) => m.analysis?.category === c).length;
    const faces = media.filter((m) => (m.analysis?.faces.count ?? 0) > 0).length;
    const picks: string[] = [];
    if (faces >= Math.max(1, media.length * 0.3)) picks.push("family", "wedding", "lifestyle");
    if (count("food")) picks.push("food");
    if (count("animals")) picks.push("family");
    if (count("vehicles")) picks.push("adventure", "travel");
    if (count("scenery") >= media.length * 0.4) picks.push("travel", "cinematic", "documentary");
    if (media.some((m) => (m.analysis?.motion ?? 0) > 0.06)) picks.push("sports", "social media");
    if (!picks.length) picks.push("cinematic", "social media");
    return [...new Set(picks)];
  }, [media]);
  const shown: TemplateDef[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = filter === "featured" ? DEMO_TEMPLATES : filter === "for-you" ? TEMPLATES.filter((t) => recommended.includes(t.categories[0])) : filter === "all" ? TEMPLATES : TEMPLATES.filter((t) => t.categories[0] === filter);
    if (q) list = TEMPLATES.filter((t) => (t.name + " " + t.description + " " + t.categories.join(" ")).toLowerCase().includes(q));
    return list;
  }, [filter, query, recommended]);
  const usable = usableMedia(media).length;
  const pending = media.filter((m) => m.kind !== "audio" && !m.analysis).length;
  const ratio = project ? project.timeline.output.width / project.timeline.output.height : 9 / 16;

  return (
    <div className="min-h-screen pb-10">
      <TopBar title="Choose a template" back={href({ name: "project", id })} />
      <main className="mx-auto max-w-2xl px-4 pt-4">
        <p className="mb-1 text-sm text-muted">The previews use your own photos. Pick one and the editor builds the edit from your {usable} {usable === 1 ? "item" : "items"}.</p>
        {pending > 0 && <p className="mb-2 text-xs text-accent2">{pending} still being analysed: the edit works now, and improves once analysis finishes.</p>}
        {error && <p className="mb-3 rounded-2xl border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search 100 templates…" data-testid="template-search"
          className="mt-3 w-full rounded-2xl border border-line bg-panel px-4 py-2.5 text-sm outline-none focus:border-accent" />
        <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1" data-testid="category-chips">
          {[["featured", "Featured"], ["for-you", "For your media"], ["all", "All 100"], ...CATEGORIES.map((c) => [c, c[0].toUpperCase() + c.slice(1)])].map(([k, label]) => (
            <button key={k} onClick={() => { setFilter(k); setQuery(""); }}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${filter === k && !query ? "grad border-transparent text-white" : "border-line bg-panel2"}`}>{label}</button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted" data-testid="template-count">{shown.length} {shown.length === 1 ? "template" : "templates"}</p>
        <ul className="mt-2 grid grid-cols-2 gap-3" data-testid="template-list">
          {shown.map((t) => (
            <li key={t.id} className="overflow-hidden rounded-2xl border border-line bg-panel">
              <LazyPreview template={t} thumbs={thumbs} ratio={ratio} />
              <div className="p-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: t.accent }} />
                  <span className="truncate font-semibold">{t.name}</span>
                </div>
                <p className="mt-1 line-clamp-3 text-xs text-muted">{t.description}</p>
                <p className="mt-1 text-[11px] text-muted">{t.bpm} bpm · {t.categories.slice(0, 2).join(", ")}</p>
                <Button kind="primary" className="mt-2 min-h-10 w-full text-sm" disabled={!usable || !!busy} onClick={() => choose(t.id)}>
                  {busy === t.id ? "Building…" : "Use this"}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

/** Animates a template preview only while its card is on screen (100 cards would drain the phone). */
function LazyPreview({ template, thumbs, ratio }: { template: TemplateDef; thumbs: string[]; ratio: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={box} style={{ aspectRatio: ratio }} className="w-full bg-black">
      {visible ? <TemplatePreview template={template} thumbs={thumbs} ratio={ratio} className="w-full" />
        : <div className="h-full w-full" style={{ background: `linear-gradient(135deg, ${template.accent}55, #111)` }} />}
    </div>
  );
}
