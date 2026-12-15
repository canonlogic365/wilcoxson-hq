import { createContext, useContext, useSyncExternalStore } from "react";
import type { HubStore } from "../store/types";

const StoreContext = createContext<HubStore | null>(null);

export function StoreProvider({ store, children }: { store: HubStore; children: React.ReactNode }) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): HubStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error("Missing store");
  return store;
}

export function useAppState() {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
