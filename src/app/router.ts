import { useEffect, useState } from "react";

/** Tiny hash router: GitHub Pages serves one file, so routes live after "#". */
export type Route = { name: "home" } | { name: "project"; id: string } | { name: "device" };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "project" && parts[1]) return { name: "project", id: decodeURIComponent(parts[1]) };
  if (parts[0] === "device") return { name: "device" };
  return { name: "home" };
}

export const href = (r: Route): string => (r.name === "project" ? `#/project/${encodeURIComponent(r.id)}` : r.name === "device" ? "#/device" : "#/");
export const navigate = (r: Route) => { location.hash = href(r); };

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const on = () => { setRoute(parseRoute(location.hash)); window.scrollTo(0, 0); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}
