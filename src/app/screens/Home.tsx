import { useEffect, useState } from "react";
import type { Project } from "../../core/storage/projects";
import { store } from "../store";
import { href, navigate } from "../router";
import { BlobImage, Button, TopBar } from "../components/ui";

interface Row { project: Project; count: number; thumb: Blob | null }

export function Home() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const projects = await store.listProjects();
        setRows(await Promise.all(projects.map(async (project) => {
          const media = await store.listMedia(project.id);
          return { project, count: media.length, thumb: media[0] ? await store.getThumbnail(media[0].id) : null };
        })));
      } catch (e) {
        setError("Your projects couldn't be opened: " + (e as Error).message);
        setRows([]);
      }
    })();
  }, []);

  const create = async () => {
    const d = new Date();
    const p = await store.createProject(`Video · ${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`);
    navigate({ name: "project", id: p.id });
  };

  return (
    <div className="min-h-screen">
      <TopBar title={<span>Pro <span className="grad-text">Studio</span></span>}
        right={<a href={href({ name: "device" })} className="rounded-full border border-line px-3 py-1.5 text-xs text-muted">Device check</a>} />
      <main className="mx-auto max-w-2xl space-y-6 px-4 pb-16 pt-6">
        <section className="relative overflow-hidden rounded-[28px] border border-line bg-gradient-to-br from-[#221a4a] via-panel to-[#0f2a2c] p-6">
          <div className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-accent/30 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-12 -left-8 h-40 w-40 rounded-full bg-accent2/20 blur-3xl" />
          <h1 className="relative text-[28px] font-bold leading-tight">Turn your photos and clips into a pro edit</h1>
          <p className="relative mt-2 text-[15px] text-muted">Cuts, transitions and motion on the beat, made on your phone. Free, no account, nothing uploaded.</p>
          <Button kind="primary" onClick={create} className="relative mt-5 w-full text-base">＋ New video</Button>
        </section>

        {error && <p className="rounded-2xl border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">Your projects</h2>
          {rows === null ? <p className="text-muted">Loading…</p> : rows.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line p-6 text-center text-muted">No projects yet. Tap <b className="text-fg">New video</b> to start.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3" data-testid="project-list">
              {rows.map(({ project, count, thumb }) => (
                <li key={project.id}>
                  <a href={href({ name: "project", id: project.id })} className="block overflow-hidden rounded-2xl border border-line bg-panel active:scale-[.98]">
                    <BlobImage blob={thumb} className="aspect-[4/5] w-full object-cover" />
                    <div className="p-3">
                      <div className="truncate text-sm font-semibold">{project.name}</div>
                      <div className="text-xs text-muted">{count} {count === 1 ? "item" : "items"} · {project.timeline.output.aspect}</div>
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
