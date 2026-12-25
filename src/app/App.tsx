import { lazy, Suspense } from "react";
import { useRoute } from "./router";
import { Home } from "./screens/Home";
import { ProjectScreen } from "./screens/Project";

// screens that carry the template engine and the video engine load on demand
const TemplatesScreen = lazy(() => import("./screens/Templates").then((m) => ({ default: m.TemplatesScreen })));
const EditScreen = lazy(() => import("./screens/Edit").then((m) => ({ default: m.EditScreen })));
const EditorScreen = lazy(() => import("./screens/Editor").then((m) => ({ default: m.EditorScreen })));

// the diagnostics screen carries the video engine: load it only when opened
const QA = lazy(() => import("./screens/QA").then((m) => ({ default: m.QA })));
const Lab = lazy(() => import("./screens/Lab").then((m) => ({ default: m.Lab })));
const DeviceCheck = lazy(() => import("./screens/DeviceCheck").then((m) => ({ default: m.DeviceCheck })));

export function App() {
  const route = useRoute();
  if (route.name === "project") return <ProjectScreen key={route.id} id={route.id} />;
  if (route.name === "qa") return <Suspense fallback={<div className="p-6 text-muted">Loading…</div>}><QA key={route.id} id={route.id} /></Suspense>;
  if (route.name === "library") return <Suspense fallback={<div className="p-6 text-muted">Loading…</div>}><TemplatesScreen key="library" /></Suspense>;
  if (route.name === "templates") return <Suspense fallback={<div className="p-6 text-muted">Loading…</div>}><TemplatesScreen key={route.id} id={route.id} /></Suspense>;
  if (route.name === "edit") return <Suspense fallback={<div className="p-6 text-muted">Loading…</div>}><EditScreen key={route.id} id={route.id} /></Suspense>;
  if (route.name === "editor") return <Suspense fallback={<div className="p-6 text-muted">Loading…</div>}><EditorScreen key={route.id} id={route.id} /></Suspense>;
  if (route.name === "lab") return <Suspense fallback={<div className="p-6 text-muted">Loading…</div>}><Lab /></Suspense>;
  if (route.name === "device") return <Suspense fallback={<div className="p-6 text-muted">Loading…</div>}><DeviceCheck /></Suspense>;
  return <Home />;
}
