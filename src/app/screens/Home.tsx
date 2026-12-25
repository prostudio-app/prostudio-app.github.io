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
      <TopBar title={<span className="font-extrabold tracking-tight">Pro <span className="grad-text">Studio</span></span>} />
      <main className="screen-in mx-auto max-w-2xl space-y-6 px-4 pb-16 pt-6">
        <section className="glass relative overflow-hidden rounded-[28px] p-6" data-testid="dashboard">
          <div className="pointer-events-none absolute -right-12 -top-12 h-52 w-52 rounded-full bg-accent/35 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-14 -left-10 h-44 w-44 rounded-full bg-accent2/25 blur-3xl" />
          <div className="pointer-events-none absolute right-6 top-6 h-2 w-2 animate-pulse rounded-full bg-gold shadow-[0_0_18px_4px_rgba(240,192,74,.6)]" />
          <p className="relative text-xs font-semibold uppercase tracking-[.2em] text-gold">AI video generator</p>
          <h1 className="relative mt-2 text-[30px] font-extrabold leading-[1.1]">Turn photos and clips into a <span className="grad-text">professional edit</span></h1>
          <p className="relative mt-2 text-[15px] text-muted">Mixed transitions, effects, animated text and cuts on the beat. Pick a length, pick a style, done. Free, on your phone, nothing uploaded.</p>
          <Button kind="primary" onClick={create} className="relative mt-5 w-full text-base" data-testid="new-video">✦ Create with AI</Button>
        </section>

        <section className="grid grid-cols-3 gap-3 text-center text-sm" aria-label="Shortcuts">
          <button type="button" onClick={create} className="glass rounded-2xl p-4 font-semibold active:scale-[.98]"><span className="block text-2xl">＋</span>New project</button>
          <a href={href({ name: "library" })} className="glass rounded-2xl p-4 font-semibold active:scale-[.98]" data-testid="open-library"><span className="block text-2xl">▦</span>Templates</a>
          <a href={href({ name: "device" })} className="glass rounded-2xl p-4 font-semibold active:scale-[.98]"><span className="block text-2xl">⚙</span>Device check</a>
        </section>

        {error && <p className="rounded-2xl border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">Recent & saved projects</h2>
          {rows === null ? <p className="text-muted">Loading…</p> : rows.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line p-6 text-center text-muted">No projects yet. Tap <b className="text-fg">Create with AI</b> to start.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3" data-testid="project-list">
              {rows.map(({ project, count, thumb }) => (
                <li key={project.id}>
                  <a href={href({ name: "project", id: project.id })} className="glass block overflow-hidden rounded-2xl active:scale-[.98]">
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
