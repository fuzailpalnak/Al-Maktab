import { useRouter } from "expo-router";
import { useStore } from "./use.tsx";

/** Leaves the introduction for good. Someone who has books already, and came from the help page, is back at them. */
export function useEnter() {
  const store = useStore(), router = useRouter();
  return async (toLibrary: boolean) => {
    await store.remember("welcomed", true);
    const books = (await store.shelf()).length > 0, inside = router.canDismiss();
    if (inside) router.dismissAll();
    if (books && inside) return;
    router.replace("/");
    if (toLibrary && !books) router.push("/library");
  };
}
