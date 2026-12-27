import { useRouter } from "expo-router";
import { useStore } from "./use.tsx";

/** Leaves the introduction for good. Someone who came back to it from the app returns to where they were. */
export function useEnter() {
  const store = useStore(), router = useRouter();
  return async (toLibrary: boolean) => {
    await store.remember("welcomed", true);
    if ((await store.shelf()).length && router.canGoBack()) { router.back(); return; }
    if (router.canDismiss()) router.dismissAll();
    router.replace("/");
    if (toLibrary) router.push("/library");
  };
}
