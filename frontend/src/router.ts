import { useSyncExternalStore } from "react";

// Hash routes keep the FastAPI static mount simple (no server-side fallback needed).
export type Route =
  | { name: "home" }
  | { name: "new" }
  | { name: "morph-preview" }
  | { name: "speech-preview" }
  | { name: "consultation"; id: string };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "");
  if (path === "/new") return { name: "new" };
  if (path === "/morph-preview") return { name: "morph-preview" };
  if (path === "/speech-preview") return { name: "speech-preview" };
  const match = /^\/sessions\/([0-9a-f]{32})$/.exec(path);
  if (match) return { name: "consultation", id: match[1] };
  return { name: "home" };
}

export const paths = {
  home: "#/",
  new: "#/new",
  consultation: (id: string) => `#/sessions/${id}`,
};

export function navigate(path: string): void {
  window.location.hash = path;
}

const subscribe = (callback: () => void) => {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
};

export function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash);
}
