import { useEffect, useState } from "react";

/** Tiny hash router: GitHub Pages serves one file, so routes live after "#". */
export type Route = { name: "home" } | { name: "project"; id: string } | { name: "templates"; id: string } | { name: "edit"; id: string } | { name: "editor"; id: string } | { name: "device" } | { name: "lab" } | { name: "library" } | { name: "qa"; id: string };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "project" && parts[1]) {
    const id = decodeURIComponent(parts[1]);
    if (parts[2] === "templates") return { name: "templates", id };
    if (parts[2] === "edit") return { name: "edit", id };
    if (parts[2] === "editor") return { name: "editor", id };
    if (parts[2] === "qa") return { name: "qa", id };
    return { name: "project", id };
  }
  if (parts[0] === "device") return { name: "device" };
  if (parts[0] === "lab") return { name: "lab" };
  if (parts[0] === "library") return { name: "library" };
  return { name: "home" };
}

export const href = (r: Route): string => {
  switch (r.name) {
    case "project": return `#/project/${encodeURIComponent(r.id)}`;
    case "templates": return `#/project/${encodeURIComponent(r.id)}/templates`;
    case "edit": return `#/project/${encodeURIComponent(r.id)}/edit`;
    case "editor": return `#/project/${encodeURIComponent(r.id)}/editor`;
    case "device": return "#/device";
    case "lab": return "#/lab";
    case "library": return "#/library";
    case "qa": return `#/project/${encodeURIComponent(r.id)}/qa`;
    default: return "#/";
  }
};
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
