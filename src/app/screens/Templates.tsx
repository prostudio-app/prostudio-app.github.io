import { useEffect, useState } from "react";
import type { MediaItem, Project } from "../../core/storage/projects";
import { TEMPLATES } from "../../core/templates/library";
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

  useEffect(() => {
    let urls: string[] = [];
    (async () => {
      const p = await store.getProject(id);
      if (!p) { navigate({ name: "home" }); return; }
      const m = await store.listMedia(id);
      setProject(p); setMedia(m);
      const ranked = [...m].sort((a, b) => (b.analysis?.quality ?? 0) - (a.analysis?.quality ?? 0)).slice(0, 8);
      const blobs = await Promise.all(ranked.map((x) => store.getThumbnail(x.id)));
      urls = blobs.filter((b): b is Blob => !!b).map((b) => URL.createObjectURL(b));
      setThumbs(urls);
    })().catch((e) => setError((e as Error).message));
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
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
        <ul className="mt-3 grid grid-cols-2 gap-3" data-testid="template-list">
          {TEMPLATES.map((t) => (
            <li key={t.id} className="overflow-hidden rounded-2xl border border-line bg-panel">
              <TemplatePreview template={t} thumbs={thumbs} ratio={ratio} className="w-full" />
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
