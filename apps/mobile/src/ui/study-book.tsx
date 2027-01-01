import { useRouter } from "expo-router";
import { createContext, use, useCallback, useState, type ReactNode } from "react";
import type { ShelfBook } from "../data/store.ts";
import { Notice } from "./notice.tsx";
import { Button } from "./parts.tsx";
import { useTakeNotes } from "./take-notes.tsx";

const StudyBook = createContext<(book: ShelfBook) => void>(() => undefined);
/** Opens a book of the shelf to study its notes. Without any it says so, and leads to taking the first. */
export const useStudy = () => use(StudyBook);

export function AsksToStudy({ children }: { children: ReactNode }) {
  const router = useRouter(), takeNotes = useTakeNotes(), [empty, setEmpty] = useState<ShelfBook | null>(null);
  const go = useCallback((b: ShelfBook) => { if (b.notes || b.linked) router.push(`/study/${b.id}`); else setEmpty(b); }, [router]);
  const close = useCallback(() => setEmpty(null), []);
  return (
    <StudyBook value={go}>
      {children}
      {empty && <Notice icon="book" title="No notes to study yet" book={empty} onClose={close}
        text="Study takes you through the notes you took in a book. Add your first note, and it will be here to study.">
        <Button look="main" big icon="edit" onPress={() => { close(); takeNotes(empty.id); }}>Take notes</Button>
        <Button look="bare" onPress={close}>Not now</Button>
      </Notice>}
    </StudyBook>
  );
}
