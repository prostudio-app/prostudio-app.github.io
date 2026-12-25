import { useCallback, useEffect, useState } from "react";
import type { EditSettings, MediaItem, Project } from "../../core/storage/projects";
import type { ScenePlan } from "../../core/adapt/adapt";
import { averageSpeed } from "../../core/adapt/adapt";
import { templateById } from "../../core/templates/library";
import { EFFECTS } from "../../core/effects/catalog";
import { formatDuration } from "../../core/util/format";
import { store } from "../store";
import { href, navigate } from "../router";
import { BlobImage, Button, Card, TopBar } from "../components/ui";
import { generateEdit } from "../edit";
import { Player } from "../components/Player";
import type { AssetBlob } from "../../core/render/media-source";

const ROLE: Record<ScenePlan["role"], string> = { opener: "Opening", build: "Build-up", burst: "Fast cut", hero: "Hero moment", montage: "Montage", closer: "Closing" };
const MOTION: Record<string, string> = {
  none: "Still", pushIn: "Push in", pushInFast: "Fast push", pullOut: "Pull out", punchZoom: "Punch zoom", panLeft: "Pan left", panRight: "Pan right",
  tiltUp: "Tilt up", tiltDown: "Tilt down", drift: "Drift", shakeHit: "Shake hit", spinIn: "Spin in", swing3d: "3D swing", riseFade: "Rise & fade",
};
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

const blobCache = new Map<string, Promise<Blob | null>>();
const getBlob = (mediaId: string) => { if (!blobCache.has(mediaId)) blobCache.set(mediaId, store.getFile(mediaId)); return blobCache.get(mediaId)!; };

export function EditScreen({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, Blob | null>>({});
  const [plan, setPlan] = useState<ScenePlan[]>([]);
  const [duration, setDuration] = useState(0);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (p: Project, m: MediaItem[], edit: EditSettings) => {
    setBusy(true); setError(null);
    try {
      const { project: next, result } = await generateEdit(p, m, edit);
      setProject(next); setPlan(result.plan); setDuration(result.durationMs);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const p = await store.getProject(id);
      if (!p) { navigate({ name: "home" }); return; }
      if (!p.edit) { navigate({ name: "templates", id }); return; }
      const m = await store.listMedia(id);
      setMedia(m);
      setThumbs(Object.fromEntries(await Promise.all(m.map(async (x) => [x.id, await store.getThumbnail(x.id)] as const))));
      await run(p, m, p.edit); // regenerate from the saved settings: media may have changed meanwhile
    })().catch((e) => setError((e as Error).message));
  }, [id, run]);

  if (!project?.edit) return <div className="min-h-screen"><TopBar title="Loading…" back={href({ name: "project", id })} />{error && <p className="p-4 text-bad">{error}</p>}</div>;
  const edit = project.edit;
  const template = templateById(edit.templateId)!;
  const update = (patch: Partial<EditSettings>) => run(project, media, { ...edit, ...patch });
  const byId = new Map(media.map((m) => [m.id, m]));
  const assetBlob = async (assetId: string): Promise<AssetBlob | null> => {
    const m = byId.get(assetId);
    const blob = m ? await getBlob(assetId) : null;
    return m && blob ? { kind: m.kind === "video" ? "video" : "image", blob } : null;
  };

  return (
    <div className="min-h-screen pb-36">
      <TopBar title={template.name} back={href({ name: "templates", id })}
        right={<span className="pr-1 text-sm text-muted" data-testid="edit-duration">{formatDuration(duration)}</span>} />
      <main className="mx-auto max-w-2xl space-y-4 px-4 pt-4">
        {error && <p className="rounded-2xl border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}

        <Player timeline={project.timeline} assets={assetBlob} />

        <Card>
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => update({ seed: edit.seed + 1 })} disabled={busy}>↻ Regenerate</Button>
            <Button onClick={() => navigate({ name: "templates", id })}>Change template</Button>
          </div>
          <label className="mt-3 flex items-center justify-between gap-3 text-sm">
            <span>Use all my media <span className="block text-xs text-muted">Off: the editor keeps the best shots</span></span>
            <input type="checkbox" checked={edit.includeAll} onChange={(e) => update({ includeAll: e.target.checked })} className="h-5 w-5 accent-accent" data-testid="include-all" />
          </label>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <label className="text-xs text-muted">Title
              <input defaultValue={edit.title} onBlur={(e) => e.target.value !== edit.title && update({ title: e.target.value })} data-testid="title-input"
                className="mt-1 w-full rounded-xl border border-line bg-panel2 px-3 py-2 text-sm text-fg outline-none focus:border-accent" />
            </label>
            <label className="text-xs text-muted">Closing text
              <input defaultValue={edit.outro} onBlur={(e) => e.target.value !== edit.outro && update({ outro: e.target.value })}
                className="mt-1 w-full rounded-xl border border-line bg-panel2 px-3 py-2 text-sm text-fg outline-none focus:border-accent" />
            </label>
          </div>
        </Card>

        <section>
          <h2 className="mb-2 flex items-baseline justify-between text-sm font-semibold uppercase tracking-wider text-muted">
            <span>Storyboard</span><span data-testid="scene-count">{plan.length} scenes · {project.timeline.transitions.length} transitions</span>
          </h2>
          <ol className="space-y-2" data-testid="storyboard">
            {plan.map((s, i) => {
              const m = byId.get(s.mediaId);
              const sp = averageSpeed(s.speed);
              return (
                <li key={s.instanceId}>
                  {s.transitionIn && (
                    <div className="flex items-center gap-2 py-1 pl-6 text-[11px] text-accent2" data-testid="transition">
                      <span className="h-3 w-px bg-accent2/60" />{EFFECTS[s.transitionIn.type]?.label ?? s.transitionIn.type} · {secs(s.transitionIn.durationMs)}
                    </div>
                  )}
                  <button onClick={() => setReplacing(replacing === s.instanceId ? null : s.instanceId)} data-testid="scene"
                    className={`flex w-full items-center gap-3 rounded-2xl border bg-panel p-2 text-left ${replacing === s.instanceId ? "border-accent" : "border-line"}`}>
                    <span className="w-5 text-center text-xs text-muted">{i + 1}</span>
                    <BlobImage blob={thumbs[s.mediaId] ?? null} className="h-16 w-12 shrink-0 rounded-lg object-cover" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-sm font-semibold">
                        {ROLE[s.role]}{s.pinned && <span className="rounded bg-accent/25 px-1 text-[10px] text-[#c9c3ff]">your pick</span>}{s.reused && <span className="rounded bg-line px-1 text-[10px] text-muted">reused</span>}
                      </span>
                      <span className="block truncate text-xs text-muted">{secs(s.startMs)}–{secs(s.startMs + s.durationMs)} · {MOTION[s.motion] ?? s.motion}{sp < 0.98 ? ` · slow-mo ${Math.round(sp * 100)}%` : ""}</span>
                      <span className="block truncate text-[11px] text-muted">{m?.name}{m?.kind === "video" ? ` · uses ${secs(s.inMs)}–${secs(s.inMs + Math.min(m.durationMs, s.durationMs * sp))}` : ""}</span>
                    </span>
                  </button>
                  {replacing === s.instanceId && (
                    <div className="mt-2 rounded-2xl border border-line bg-panel2 p-2" data-testid="replace-sheet">
                      <p className="mb-2 px-1 text-xs text-muted">Pick media for this scene. Its motion, timing and transition stay the same.</p>
                      <ul className="grid grid-cols-5 gap-1.5">
                        {media.filter((x) => x.kind !== "audio").map((x) => (
                          <li key={x.id}>
                            <button onClick={() => { setReplacing(null); update({ pins: { ...edit.pins, [s.instanceId]: x.id } }); }} data-testid="replace-option"
                              className={`block w-full overflow-hidden rounded-lg border ${x.id === s.mediaId ? "border-accent" : "border-transparent"}`}>
                              <BlobImage blob={thumbs[x.id] ?? null} className="aspect-square w-full object-cover" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      </main>

      <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-ink/90 backdrop-blur-xl">
        <div className="mx-auto max-w-2xl p-3">
          <Button kind="primary" className="w-full" disabled>Export video</Button>
          <p className="mt-1.5 text-center text-xs text-muted">Export arrives in the next step of this build.</p>
        </div>
      </div>
    </div>
  );
}
