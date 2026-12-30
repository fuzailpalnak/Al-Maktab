import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import Animated, { FadeInDown, FadeOut, SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSync } from "../data/backup.tsx";
import type { ShelfBook } from "../data/store.ts";
import { useStore } from "../data/use.tsx";
import { count, plainTitle } from "../study/names.ts";
import { Over } from "./over.tsx";
import { Button, Icon, sheet, Star, T } from "./parts.tsx";
import { color } from "./theme.ts";

const DeleteNotes = createContext<(book: ShelfBook) => void>(() => undefined);
/** Deletes all notes of a book, after asking. The one way to do it: nothing is deleted before the red button is pressed. */
export const useDeleteNotes = () => use(DeleteNotes);

export function AsksToDelete({ children }: { children: ReactNode }) {
  const store = useStore(), insets = useSafeAreaInsets(), { sync, session } = useSync();
  const [book, setBook] = useState<ShelfBook | null>(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false), [done, setDone] = useState("");
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(""), 5000); return () => clearTimeout(t); }, [done]);
  const ask = useCallback((b: ShelfBook) => { setDone(""); setFailed(false); setBook(b); }, []);
  const close = useCallback(() => { if (!busy) setBook(null); }, [busy]);
  const remove = async () => {
    if (!book) return;
    setBusy(true); setFailed(false);
    try {
      await store.deleteNotesIn(book.id);
      setBook(null); setDone(`${count(book.notes, "note")} deleted. The book is still here.`);
      void sync.run(); // off the server at once; without internet, at the next backup
    } catch (e) { console.error(e); setFailed(true); }
    setBusy(false);
  };
  return (
    <DeleteNotes value={ask}>
      {children}
      {book && <Over onClose={close}>
        <Animated.View entering={SlideInDown.duration(260)} accessibilityViewIsModal style={{ ...sheet, paddingHorizontal: 24, paddingTop: 28, paddingBottom: Math.max(insets.bottom, 16) + 12 }}>
          <View style={{ alignItems: "center" }}><Star size={72} fill={color.accentTint}><Icon name="bin" size={28} tone={color.accent} /></Star></View>
          <T as="title" accessibilityRole="header" style={{ textAlign: "center", paddingTop: 20 }}>{`Delete your ${count(book.notes, "note")}?`}</T>
          <T as="strong" name style={{ paddingTop: 8, alignSelf: "center" }}>{plainTitle(book.title, book.name)}</T>
          <T tone={color.soft} style={{ textAlign: "center", paddingTop: 16 }}>{`They are deleted from this phone${session?.cloud ? " and from your backup" : ""}, and cannot be brought back. The book stays, and so do your notes in other books.`}</T>
          {failed && <T tone={color.accent} accessibilityLiveRegion="polite" style={{ textAlign: "center", paddingTop: 12 }}>They couldn't be deleted. Try again.</T>}
          <View style={{ gap: 12, paddingTop: 28 }}>
            <Button big disabled={busy} onPress={close}>Keep my notes</Button>
            <Button look="main" big busy={busy} onPress={() => void remove()}>{`Delete ${count(book.notes, "note")}`}</Button>
          </View>
        </Animated.View>
      </Over>}
      {!!done && <Animated.View entering={FadeInDown.duration(300)} exiting={FadeOut.duration(200)} accessibilityLiveRegion="polite" style={{ position: "absolute", left: 20, right: 20, bottom: Math.max(insets.bottom, 8) + 88, alignItems: "center", pointerEvents: "none" }}>
        <View style={{ width: "100%", maxWidth: 440, paddingVertical: 14, paddingHorizontal: 20, borderRadius: 26, backgroundColor: color.ink }}><T as="small" tone={color.onInk} style={{ textAlign: "center" }}>{done}</T></View>
      </Animated.View>}
    </DeleteNotes>
  );
}
