import { useEffect, useState } from "react";
import { isDemoConfig, probeBackend, readConfig, wantsDemo } from "./config";
import { createDemoStore } from "./store/demo";
import { createLiveStore } from "./store/live";
import type { HubStore } from "./store/types";
import { Join, NewPassword, Door } from "./ui/door";
import { Shell } from "./ui/shell";
import { StoreProvider, useAppState, useStore } from "./ui/useStore";

export type Route =
  | { name: "chat"; roomId?: string }
  | { name: "tasks" }
  | { name: "people" }
  | { name: "settings" }
  | { name: "join"; token: string }
  | { name: "door" }
  | { name: "signin" }
  | { name: "start" }
  | { name: "reset" };

export function parseRoute(hash: string): Route {
  const path = (hash.replace(/^#/, "") || "/").split("?")[0];
  if (path.startsWith("/join/")) return { name: "join", token: decodeURIComponent(path.slice(6)) };
  if (path === "/signin") return { name: "signin" };
  if (path === "/start") return { name: "start" };
  if (path === "/reset") return { name: "reset" };
  if (path === "/door") return { name: "door" };
  if (path === "/tasks") return { name: "tasks" };
  if (path === "/people") return { name: "people" };
  if (path === "/settings") return { name: "settings" };
  if (path.startsWith("/chat/")) return { name: "chat", roomId: decodeURIComponent(path.slice(6)) };
  return { name: "chat" };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

export function App() {
  const [store, setStore] = useState<HubStore | null>(null);
  useEffect(() => {
    let cancel = false;
    const config = readConfig();
    const search = window.location.search;
    if (wantsDemo(search) || isDemoConfig(config)) {
      setStore(createDemoStore({
        animate: true,
        reason: wantsDemo(search)
          ? "Demo mode is on (?demo=1). Open the site without it when you want the live porch."
          : undefined,
      }));
      return () => {
        cancel = true;
      };
    }
    void probeBackend(config).then((result) => {
      if (cancel) return;
      setStore(result.ok ? createLiveStore(config) : createDemoStore({ animate: true, reason: result.reason }));
    });
    return () => {
      cancel = true;
    };
  }, []);
  if (!store) {
    return <p className="splash">Lighting the porch…</p>;
  }
  return (
    <StoreProvider store={store}>
      <Root />
    </StoreProvider>
  );
}

function Root() {
  const state = useAppState();
  const store = useStore();
  const route = useRoute();
  useEffect(() => {
    const theme = state.me?.theme ?? "soft";
    document.documentElement.dataset.theme = theme;
    const colors: Record<string, string> = { light: "#f7f4ee", dark: "#14110e", soft: "#efe4d4", aurora: "#0c1024" };
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", colors[theme] ?? "#efe4d4");
  }, [state.me?.theme]);
  useEffect(() => {
    if (route.name === "chat" && route.roomId) store.setActiveRoom(route.roomId);
  }, [route, store]);
  if (!state.ready) return <p className="splash">Lighting the porch…</p>;
  if (route.name === "join") return <Join token={route.token} />;
  if (state.passwordRecovery) return <NewPassword />;
  const atDoor = !state.me || route.name === "door" || route.name === "signin" || route.name === "start" || route.name === "reset";
  if (atDoor) return <Door route={state.me ? route : route.name === "chat" ? { name: "door" } : route} />;
  return <Shell route={route} />;
}
