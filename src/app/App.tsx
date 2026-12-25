import { lazy, Suspense } from "react";
import { useRoute } from "./router";
import { Home } from "./screens/Home";
import { ProjectScreen } from "./screens/Project";

// the diagnostics screen carries the video engine: load it only when opened
const DeviceCheck = lazy(() => import("./screens/DeviceCheck").then((m) => ({ default: m.DeviceCheck })));

export function App() {
  const route = useRoute();
  if (route.name === "project") return <ProjectScreen key={route.id} id={route.id} />;
  if (route.name === "device") return <Suspense fallback={<div className="p-6 text-muted">Loading…</div>}><DeviceCheck /></Suspense>;
  return <Home />;
}
