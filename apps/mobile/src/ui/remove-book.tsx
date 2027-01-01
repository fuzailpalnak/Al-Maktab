import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import Animated, { FadeInDown, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSync } from "../data/backup.tsx";
import type { ShelfBook } from "../data/store.ts";
import { useStore } from "../data/use.tsx";
import { count } from "../study/names.ts";
import { Notice } from "./notice.tsx";
import { Button, T } from "./parts.tsx";
import { color } from "./theme.ts";

const RemoveBook = createContext<(book: ShelfBook) => void>(() => undefined);
/** Takes a book off the shelf with its notes, or only deletes the notes. The one way to do either: it always asks first. */
export const useRemoveBook = () => use(RemoveBook);

export function AsksToRemove({ children }: { children: ReactNode }) {
  const store = useStore(), insets = useSafeAreaInsets(), { sync, session } = useSync();
  const [book, setBook] = useState<ShelfBook | null>(null), [busy, setBusy] = useState<"book" | "notes" | null>(null), [failed, setFailed] = useState(false), [done, setDone] = useState("");
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(""), 5000); return () => clearTimeout(t); }, [done]);
  const ask = useCallback((b: ShelfBook) => { setDone(""); setFailed(false); setBook(b); }, []);
  const close = useCallback(() => { if (!busy) setBook(null); }, [busy]);
  const remove = async (what: "book" | "notes") => {
    if (!book) return;
    const notes = count(book.notes, "note");
    setBusy(what); setFailed(false);
    try {
      if (what === "book") await store.removeBook(book.id); else await store.deleteNotesIn(book.id);
      const empty = !(await store.shelf()).length; // an empty shelf says it itself, and has its button where the words would be
      setBook(null); if (!empty) setDone(what === "notes" ? `${notes} deleted. The book is still here.` : book.notes ? `Book and ${notes} removed.` : "Book removed.");
      void sync.run(); // off the server at once; without internet, at the next backup
    } catch (e) { console.error(e); setFailed(true); }
    setBusy(null);
  };
  return (
    <RemoveBook value={ask}>
      {children}
      {book && <Notice icon="bin" title="Remove this book?" book={book} onClose={close} {...(failed && { failed: "That didn't work. Try again." })}
        text={book.notes ? `Your ${count(book.notes, "note")} in it ${book.notes === 1 ? "is" : "are"} deleted too, from this phone${session?.cloud ? " and from your backup" : ""}, and cannot be brought back. Your notes in other books stay.`
          : "You have no notes in it, so nothing is lost. You can get the book again at any time."}>
        <Button look="main" big disabled={!!busy} busy={busy === "book"} onPress={() => void remove("book")}>{book.notes ? `Remove book and ${count(book.notes, "note")}` : "Remove book"}</Button>
        {book.notes > 0 && <Button big disabled={!!busy} busy={busy === "notes"} onPress={() => void remove("notes")}>Delete the notes, keep the book</Button>}
        <Button look="bare" disabled={!!busy} onPress={close}>{book.notes ? "Keep everything" : "Keep the book"}</Button>
      </Notice>}
      {!!done && <Animated.View entering={FadeInDown.duration(300)} exiting={FadeOut.duration(200)} accessibilityLiveRegion="polite" style={{ position: "absolute", left: 20, right: 20, bottom: Math.max(insets.bottom, 8) + 164 /* over Get a book */, alignItems: "center", pointerEvents: "none" }}>
        <View style={{ width: "100%", maxWidth: 440, paddingVertical: 14, paddingHorizontal: 20, borderRadius: 26, backgroundColor: color.ink }}><T as="small" tone={color.onInk} style={{ textAlign: "center" }}>{done}</T></View>
      </Animated.View>}
    </RemoveBook>
  );
}
