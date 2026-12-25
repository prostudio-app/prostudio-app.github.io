import { useEffect, useMemo, useRef, useState } from "react";
import type { MediaItem, Project } from "../../core/storage/projects";
import { TEMPLATES, templateById } from "../../core/templates/library";
import { FLAGSHIP_CATEGORIES } from "../../core/templates/flagships";
import type { TemplateDef } from "../../core/templates/schema";
import { EFFECTS } from "../../core/effects/catalog";
import { adaptTemplate, type AdaptMedia } from "../../core/adapt/adapt";
import { ASPECTS, type Timeline } from "../../core/schema/timeline";
import type { AssetBlob } from "../../core/render/media-source";
import { store } from "../store";
import { href, navigate } from "../router";
import { Button, Chips, DurationPicker, TopBar } from "../components/ui";
import { TemplatePreview } from "../components/TemplatePreview";
import { Player } from "../components/Player";
import { assetBlobFor, defaultOutro, generateEdit, textFor, usableMedia } from "../edit";

/** Older (basic) template categories that belong under each explorer category. */
const ALSO: Record<string, string[]> = {
  "cinematic": ["cinematic"], "instagram reels": ["social media", "creative motion"], "travel": ["travel", "adventure"],
  "birthday": ["celebration"], "wedding": ["wedding"], "family": ["family"], "promotional": ["marketing", "real estate", "food"],
  "business": ["business"], "product ads": ["product", "fashion"], "corporate": ["business", "educational"],
  "vlogs": ["lifestyle", "fitness", "sports"], "storytelling": ["documentary", "photography"], "music videos": ["social media", "creative motion"],
};
const inCategory = (t: TemplateDef, c: string) => t.categories.includes(c) || (t.tier === "basic" && !!ALSO[c]?.includes(t.categories[0]));
const cap = (s: string) => s.replace(/\b\w/g, (m) => m.toUpperCase());
export const PICK_KEY = "ps.pickTemplate";

/** Card facts: natural length, transition and effect names, typography and music. */
export function templateFacts(t: TemplateDef) {
  const beatMs = 60000 / t.bpm;
  const beats = t.scenes.reduce((s, x) => s + x.beats * (x.repeat ? Math.round((x.repeat[0] + x.repeat[1]) / 2) : 1), 0);
  const transitions = [...new Set([...(t.transitionPalette ? [...t.transitionPalette.calm, ...t.transitionPalette.impact] : []), ...t.scenes.map((s) => s.transitionIn?.type).filter((x): x is string => !!x)])];
  const overlays = t.scenes.filter((s) => s.overlay).map((s) => (s.overlay!.type === "confetti" ? "particles" : s.overlay!.type === "lightSweep" ? "lensFlare" : s.overlay!.type));
  const effects = [...new Set([...(t.globalEffects ?? []), ...(t.imageEffects ?? []), ...t.scenes.flatMap((s) => s.effects ?? [])].map((e) => e.type).concat(overlays))];
  const label = (n: string) => EFFECTS[n]?.label ?? n;
  return {
    seconds: Math.round((beats * beatMs) / 1000),
    aspects: t.aspects ?? ["9:16", "16:9", "1:1", "4:5"],
    transitions: transitions.map(label), effects: effects.map(label),
    typography: t.typography ?? cap([...new Set(t.scenes.map((s) => s.text?.style).filter(Boolean))].join(" & ")),
    music: t.musicStyle ?? `${t.bpm} bpm`,
  };
}

/** Which categories suit the media, and why (shown on "For your media"). */
function recommend(media: MediaItem[]): { cats: string[]; why: string } {
  const n = Math.max(1, media.length);
  const share = (c: string) => media.filter((m) => m.analysis?.category === c).length / n;
  const faces = media.filter((m) => (m.analysis?.faces.count ?? 0) > 0).length / n;
  const moving = media.filter((m) => (m.analysis?.motion ?? 0) > 0.06).length / n;
  const dark = media.filter((m) => (m.analysis?.brightness ?? 0.5) < 0.3).length / n;
  if (faces >= 0.4) return { cats: ["family", "wedding", "birthday", "vlogs"], why: `${Math.round(faces * 100)}% of your media shows people` };
  if (share("food") + share("objects") >= 0.4) return { cats: ["product ads", "promotional", "business"], why: "your media is mostly products and objects" };
  if (moving >= 0.4) return { cats: ["instagram reels", "music videos", "vlogs"], why: "your clips have lots of movement" };
  if (dark >= 0.4) return { cats: ["music videos", "cinematic"], why: "your shots are dark and moody" };
  if (share("scenery") >= 0.4) return { cats: ["travel", "cinematic", "storytelling"], why: "your media is mostly scenery" };
  return { cats: ["cinematic", "instagram reels", "storytelling"], why: "these suit any mix of photos and clips" };
}

/** Sample pictures for previews when there is no media yet (library browsing). */
async function samplePictures(): Promise<Blob[]> {
  const scenes: [string, string, string][] = [["#1e3c72", "#f2a65a", "Sunset"], ["#0f2027", "#3ec5b1", "Coast"], ["#41295a", "#f72585", "City"], ["#134e5e", "#71b280", "Forest"], ["#3a1c71", "#ffaf7b", "Party"], ["#000428", "#4ea8de", "Night"]];
  return Promise.all(scenes.map(async ([a, b, word], i) => {
    const c = new OffscreenCanvas(720, 1280), g = c.getContext("2d")!;
    const gr = g.createLinearGradient(0, 0, 720, 1280); gr.addColorStop(0, a); gr.addColorStop(1, b);
    g.fillStyle = gr; g.fillRect(0, 0, 720, 1280);
    for (let k = 0; k < 18; k++) { g.fillStyle = `hsla(${(k * 41 + i * 60) % 360},80%,70%,.28)`; g.beginPath(); g.arc((k * 131 + i * 50) % 720, (k * 211) % 1280, 30 + (k % 5) * 25, 0, 7); g.fill(); }
    g.fillStyle = "rgba(255,255,255,.9)"; g.beginPath(); g.ellipse(360, 760, 150, 260, 0, 0, 7); g.fill();
    g.fillStyle = "#fff"; g.font = "800 72px Manrope, sans-serif"; g.textAlign = "center"; g.fillText(word, 360, 260);
    return c.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  }));
}

export function TemplatesScreen({ id }: { id?: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("featured");
  const [query, setQuery] = useState("");
  const [duration, setDuration] = useState<number | null>(30000);
  const [preview, setPreview] = useState<TemplateDef | null>(null);
  const [picked] = useState(() => localStorage.getItem(PICK_KEY));

  useEffect(() => {
    let urls: string[] = [];
    let alive = true;
    (async () => {
      let blobs: (Blob | null)[];
      if (id) {
        const p = await store.getProject(id);
        if (!p) { navigate({ name: "home" }); return; }
        const m = await store.listMedia(id);
        setProject(p); setMedia(m);
        if (p.edit && p.edit.durationMs !== undefined) setDuration(p.edit.durationMs ?? null);
        const ranked = [...m].sort((a, b) => (b.analysis?.quality ?? 0) - (a.analysis?.quality ?? 0)).slice(0, 8);
        blobs = await Promise.all(ranked.map((x) => store.getThumbnail(x.id)));
      } else blobs = await samplePictures();
      if (!alive) return; // left the screen meanwhile: don't create URLs nobody will free
      urls = blobs.filter((b): b is Blob => !!b).map((b) => URL.createObjectURL(b));
      setThumbs(urls);
    })().catch((e) => setError((e as Error).message));
    return () => { alive = false; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [id]);

  const choose = async (templateId: string) => {
    if (!id) {
      // browsing the library: start a project with this template picked
      localStorage.setItem(PICK_KEY, templateId);
      const d = new Date();
      const p = await store.createProject(`Video · ${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`);
      navigate({ name: "project", id: p.id });
      return;
    }
    if (!project) return;
    setBusy(templateId); setError(null);
    try {
      const prev = project.edit;
      await generateEdit(project, media, {
        templateId, seed: 1, pins: {}, includeAll: prev?.includeAll ?? false, durationMs: duration,
        // a renamed project gives its name as the title; the automatic "Video · date" name does not
        title: prev?.title ?? (project.name.startsWith("Video · ") ? "Highlights" : project.name), outro: prev?.outro ?? defaultOutro(),
      });
      localStorage.removeItem(PICK_KEY);
      navigate({ name: "edit", id });
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  const rec = useMemo(() => recommend(media), [media]);
  const shown: TemplateDef[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) return TEMPLATES.filter((t) => (t.name + " " + t.description + " " + t.categories.join(" ")).toLowerCase().includes(q));
    const flag = TEMPLATES.filter((t) => t.tier === "flagship");
    let list = filter === "featured" ? flag
      : filter === "for-you" ? [...flag.filter((t) => rec.cats.some((c) => inCategory(t, c))), ...TEMPLATES.filter((t) => t.tier === "basic" && rec.cats.some((c) => inCategory(t, c)))]
        : filter === "all" ? TEMPLATES : [...TEMPLATES.filter((t) => t.tier === "flagship" && inCategory(t, filter)), ...TEMPLATES.filter((t) => t.tier !== "flagship" && inCategory(t, filter))];
    if (picked && filter === "featured") { const p = templateById(picked); if (p) list = [p, ...list.filter((t) => t.id !== p.id)]; }
    return list;
  }, [filter, query, rec, picked]);
  const usable = usableMedia(media).length;
  const pending = media.filter((m) => m.kind !== "audio" && !m.analysis).length;
  const ratio = project ? project.timeline.output.width / project.timeline.output.height : 9 / 16;

  return (
    <div className="min-h-screen pb-10">
      <TopBar title={id ? "Choose a template" : "Template library"} back={id ? href({ name: "project", id }) : href({ name: "home" })} />
      <main className="screen-in mx-auto max-w-2xl px-4 pt-4" data-testid="explorer">
        {id ? (
          <>
            <p className="mb-1 text-sm text-muted">Previews use your own photos. Pick a length and a style; the editor builds the edit from your {usable} {usable === 1 ? "item" : "items"}.</p>
            {pending > 0 && <p className="mb-2 text-xs text-accent2">{pending} still being analysed: the edit works now, and improves once analysis finishes.</p>}
            <div className="glass mt-3 rounded-2xl p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gold">Total length</p>
              <DurationPicker value={duration} onChange={setDuration} />
            </div>
          </>
        ) : <p className="text-sm text-muted">Browse every template with a live preview. "Start with this" opens a new project with it picked.</p>}
        {error && <p className="mb-3 mt-3 rounded-2xl border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${TEMPLATES.length} templates…`} data-testid="template-search"
          className="mt-3 w-full rounded-2xl border border-line bg-panel px-4 py-2.5 text-sm outline-none focus:border-accent" />
        <div className="-mx-4 mt-3 px-4" data-testid="category-chips">
          <Chips value={query ? "" : filter} onChange={(v) => { setFilter(v); setQuery(""); }} label="Categories"
            options={[{ value: "featured", label: "✦ Featured" }, ...(id ? [{ value: "for-you", label: "For your media" }] : []), ...FLAGSHIP_CATEGORIES.map((c) => ({ value: c as string, label: cap(c) })), { value: "all", label: `All ${TEMPLATES.length}` }]} />
        </div>
        {filter === "for-you" && !query && <p className="mt-2 text-xs text-accent2" data-testid="recommend-why">Recommended because {rec.why}.</p>}
        <p className="mt-2 text-xs text-muted" data-testid="template-count">{shown.length} {shown.length === 1 ? "template" : "templates"}</p>
        <ul className="mt-2 grid grid-cols-1 gap-4 sm:grid-cols-2" data-testid="template-list">
          {shown.map((t) => {
            const f = templateFacts(t);
            return (
              <li key={t.id} className={`glass overflow-hidden rounded-3xl ${t.id === picked ? "glow-ring" : ""}`} data-template={t.id}>
                <button type="button" className="relative block w-full" onClick={() => setPreview(t)} aria-label={`Preview ${t.name}`}>
                  <LazyPreview template={t} thumbs={thumbs} ratio={Math.max(ratio, 0.8)} />
                  <span className="glass absolute bottom-2 right-2 rounded-full px-3 py-1 text-xs font-semibold">▶ Preview</span>
                  {t.tier === "flagship" && <span className="absolute left-2 top-2 rounded-full bg-gold px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-ink">Pro</span>}
                </button>
                <div className="p-4">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: t.accent }} />
                    <span className="truncate text-[17px] font-bold">{t.name}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted">~{f.seconds}s</span>
                  </div>
                  <p className="mt-1 line-clamp-3 text-sm text-muted">{t.description}</p>
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[11px]" data-testid="card-facts">
                    <dt className="text-muted">Shapes</dt><dd>{f.aspects.join(" · ")}</dd>
                    <dt className="text-muted">Transitions</dt><dd className="line-clamp-1">{f.transitions.join(", ")}</dd>
                    <dt className="text-muted">Effects</dt><dd className="line-clamp-1">{f.effects.join(", ") || "Grade only"}</dd>
                    <dt className="text-muted">Text</dt><dd>{f.typography}</dd>
                    <dt className="text-muted">Music</dt><dd>{f.music}</dd>
                  </dl>
                  <Button kind="primary" className="mt-3 min-h-11 w-full text-sm" disabled={(!!id && !usable) || !!busy} onClick={() => choose(t.id)}>
                    {busy === t.id ? "Building…" : id ? "Use this" : "Start with this"}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </main>
      {preview && <FullPreview template={preview} media={media} project={project} duration={duration} canUse={!id || usable > 0}
        onClose={() => setPreview(null)} onUse={() => { const t = preview; setPreview(null); void choose(t.id); }} />}
    </div>
  );
}

/**
 * Full-screen preview rendered by the real engine (the same one that exports): the template
 * applied to your media, or to sample pictures when browsing without a project.
 */
function FullPreview({ template, media, project, duration, onClose, onUse, canUse }: {
  template: TemplateDef; media: MediaItem[]; project: Project | null; duration: number | null; onClose: () => void; onUse: () => void; canUse: boolean;
}) {
  const [tl, setTl] = useState<Timeline | null>(null);
  const blobs = useRef<Map<string, AssetBlob>>(new Map());
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      const output = project?.timeline.output ?? { aspect: "9:16" as const, ...ASPECTS["9:16"], fps: 30 };
      let items: AdaptMedia[];
      let lines = { captions: ["A moment to remember", "Made with Pro Studio"], chapters: ["Chapter 1 · The beginning", "Chapter 2 · Together", "Chapter 3 · The best part"] };
      const usable = usableMedia(media);
      if (usable.length) {
        items = usable;
        lines = textFor(template, media, { templateId: template.id, seed: 1, pins: {}, includeAll: false, title: "", outro: "" });
      } else {
        const pics = await samplePictures();
        items = pics.map((b, i) => { blobs.current.set(`s${i}`, { kind: "image", blob: b }); return { id: `s${i}`, kind: "image", name: `sample${i}.jpg`, width: 720, height: 1280, durationMs: 0, hasAudio: false }; });
      }
      const r = adaptTemplate(template, items, { output, seed: 1, title: project && !project.name.startsWith("Video · ") ? project.name : template.name, outro: defaultOutro(), targetDurationMs: duration ?? 20000, ...lines });
      setTl(r.timeline);
    })().catch((e) => setErr((e as Error).message));
  }, [template, media, project, duration]);
  const fromMedia = useMemo(() => assetBlobFor(media), [media]);
  const assets = async (assetId: string) => blobs.current.get(assetId) ?? fromMedia(assetId);
  return (
    <div className="screen-in fixed inset-0 z-50 flex flex-col bg-ink/95 backdrop-blur-xl" role="dialog" aria-label={`${template.name} preview`} data-testid="full-preview">
      <div className="safe-top flex items-center gap-2 px-4 py-3">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: template.accent }} />
        <span className="flex-1 truncate font-bold">{template.name}</span>
        <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full border border-line text-lg" aria-label="Close preview">✕</button>
      </div>
      <div className="mx-auto w-full max-w-md flex-1 overflow-auto px-4">
        {err ? <p className="text-bad">{err}</p> : tl ? <Player timeline={tl} assets={assets} /> : <p className="text-muted">Building the preview…</p>}
        <p className="mt-3 text-xs text-muted">{usableMedia(media).length ? "Your media, cut to this template." : "Sample pictures. With your own photos and clips the edit is built around them."}</p>
      </div>
      <div className="safe-bottom p-4">
        <Button kind="primary" className="w-full" onClick={onUse} disabled={!canUse}>{project ? "Use this template" : "Start with this"}</Button>
      </div>
    </div>
  );
}

/** Animates a template preview only while its card is on screen (a hundred cards would drain the phone). */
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
    <div ref={box} style={{ aspectRatio: ratio }} className="max-h-[420px] w-full bg-black">
      {visible ? <TemplatePreview template={template} thumbs={thumbs} ratio={ratio} className="h-full w-full" />
        : <div className="h-full w-full" style={{ background: `linear-gradient(135deg, ${template.accent}55, #111)` }} />}
    </div>
  );
}
