import { useRouter } from "expo-router";
import { createContext, use, useCallback, useState, type ReactNode } from "react";
import { useStore } from "../data/use.tsx";
import type { Teacher } from "../study/model.ts";
import { ChooseTeacher } from "./choose-teacher.tsx";
import { Over } from "./over.tsx";

interface Way { /** A text or a row to open at */ at?: string; /** Instead of the screen this is asked from, or of the last so many */ replace?: boolean | number }
type Go = (bookId: number, way?: Way) => void;
const TakeNotes = createContext<Go>(() => undefined);
/** Goes to a page that takes the place of the last `screens`, so that Back does not lead to them again. */
export function replace(router: ReturnType<typeof useRouter>, screens: number, path: string): void {
  if (screens > 1 && router.canDismiss()) router.dismiss(screens - 1);
  router.replace(path as "/");
}
/** Opens a book to take notes in. The one way in: it always asks first whose lesson it is, also when there is only one teacher. */
export const useTakeNotes = () => use(TakeNotes);

/** Lies over all screens, the bar at the bottom too, and asks under whom before the book opens. */
export function AsksTeacher({ children }: { children: ReactNode }) {
  const store = useStore(), router = useRouter();
  const [asked, setAsked] = useState<{ bookId: number; way: Way; teachers: Teacher[] } | null>(null);
  const open = useCallback((bookId: number, way: Way, notebook: string) => {
    setAsked(null);
    const path = `/read/${bookId}?notebook=${notebook}${way.at ? `&at=${encodeURIComponent(way.at)}` : "&cover=1"}` as "/";
    if (way.replace) replace(router, Number(way.replace), path); else router.push(path);
  }, [router]);
  const go = useCallback<Go>((bookId, way = {}) => {
    void (async () => {
      setAsked({ bookId, way, teachers: await store.teachers(bookId) });
    })().catch((e: unknown) => console.error(e));
  }, [store]);
  const close = useCallback(() => setAsked(null), []);
  return (
    <TakeNotes value={go}>
      {children}
      {asked && <Over onClose={close}>
        <ChooseTeacher title="Who are you studying with?" hint="Your notes are kept under this name." teachers={asked.teachers} onClose={close}
          onOnly={(t) => open(asked.bookId, asked.way, t.id)} onAdd={(name) => store.start(asked.bookId, name).then((id) => open(asked.bookId, asked.way, id))} />
      </Over>}
    </TakeNotes>
  );
}
