import { useRouter } from "expo-router";
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from "react";
import { BackHandler, Platform, Pressable, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Animated, { FadeIn } from "react-native-reanimated";
import { useStore } from "../data/use.tsx";
import type { Teacher } from "../study/model.ts";
import { ChooseTeacher } from "./choose-teacher.tsx";

interface Way { /** A text or a row to open at */ at?: string; /** Instead of the screen this is asked from */ replace?: boolean }
type Go = (bookId: number, way?: Way) => void;
const TakeNotes = createContext<Go>(() => undefined);
/** Opens a book to take notes in. The one way in, so that it is always clear first whose lesson it is. */
export const useTakeNotes = () => use(TakeNotes);

/** Lies over all screens, the bar at the bottom too, and asks when it has to: see `lesson` in the store. */
export function AsksTeacher({ children }: { children: ReactNode }) {
  const store = useStore(), router = useRouter();
  const [asked, setAsked] = useState<{ bookId: number; way: Way; teachers: Teacher[] } | null>(null);
  const open = useCallback((bookId: number, way: Way, notebook: string) => {
    setAsked(null);
    const path = `/read/${bookId}?notebook=${notebook}${way.at ? `&at=${encodeURIComponent(way.at)}` : "&cover=1"}` as "/";
    if (way.replace) router.replace(path); else router.push(path);
  }, [router]);
  const go = useCallback<Go>((bookId, way = {}) => {
    void (async () => {
      const notebook = await store.lesson(bookId);
      if (notebook) open(bookId, way, notebook); else setAsked({ bookId, way, teachers: await store.teachers(bookId) });
    })().catch((e: unknown) => console.error(e));
  }, [store, open]);
  useEffect(() => {
    if (!asked || Platform.OS === "web") return; // a browser has no such button
    const back = BackHandler.addEventListener("hardwareBackPress", () => { setAsked(null); return true; });
    return () => back.remove();
  }, [asked]);
  return (
    <TakeNotes value={go}>
      {children}
      {asked && <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
        <Animated.View entering={FadeIn.duration(220)} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(28,24,21,0.36)" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Not now" style={{ flex: 1 }} onPress={() => setAsked(null)} />
        </Animated.View>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: "flex-end", alignItems: "center", pointerEvents: "box-none" }}>
          <View style={{ width: "100%", maxWidth: 640 }}>
            <ChooseTeacher title="Who are you studying with?" hint="Your notes are kept under this name." teachers={asked.teachers} onClose={() => setAsked(null)}
              onOnly={(t) => open(asked.bookId, asked.way, t.id)} onAdd={(name) => store.start(asked.bookId, name).then((id) => open(asked.bookId, asked.way, id))} />
          </View>
        </KeyboardAvoidingView>
      </View>}
    </TakeNotes>
  );
}
