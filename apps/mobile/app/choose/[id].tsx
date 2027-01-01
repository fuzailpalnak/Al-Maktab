import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStore, useStored } from "../../src/data/use.tsx";
import type { Note } from "../../src/study/model.ts";
import { AWAY, isAlone } from "../../src/study/names.ts";
import { KINDS, OWN, type Choice } from "../../src/study/said.ts";
import { FindText } from "../../src/ui/find-text.tsx";
import { Loading } from "../../src/ui/loading.tsx";
import { NoteMeta } from "../../src/ui/note-meta.tsx";
import { Header, Slip, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color, script } from "../../src/ui/theme.ts";

/** A note whose text was left open in the lesson: here the right one is chosen, with the note in sight. */
export default function Choose() {
  const { id } = useLocalSearchParams<{ id: string }>(), router = useRouter();
  const found = useStored(async (s) => ({ note: await s.note(id), names: await s.bookNames() }), [id]), gone = !!found && !found.note?.said;
  const leave = useRef(() => (router.canGoBack() ? router.back() : router.replace("/notes")));
  useEffect(() => { if (gone) leave.current(); }, [gone]);
  return <Screen wash="plain">{found?.note?.said ? <About note={found.note} book={found.names.get(found.note.bookId)} onDone={leave.current} /> : <Loading />}</Screen>;
}

function About({ note, book, onDone }: { note: Note; book: string | undefined; onDone: () => void }) {
  const store = useStore(), insets = useSafeAreaInsets(), { kind, words } = note.said!, { one } = KINDS[kind];
  const [typed, setTyped] = useState(words), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const settle = async (key: string, choice: Choice | null) => {
    if (busy) return;
    setBusy(true); setFailed(false);
    try { await store.editNote(note.id, note.body, { kind, key, words: typed.trim() || words }, choice); onDone(); } catch (e) { console.error(e); setFailed(true); setBusy(false); }
  };
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Header title={`Choose the ${one}`} />
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16) + 24 }}>
        <View style={{ padding: 16, borderRadius: 20, backgroundColor: color.card, boxShadow: "0 8px 28px rgba(90,40,24,0.1)" }}>
          <T as="small" tone={color.soft}>In your note you saved these words</T>
          <Text style={[script(/\p{Script=Arabic}/u.test(words) ? "ar" : "en", 21), { color: color.ink, textAlign: "left" }]}>{words}</Text>
          {!!note.body && <T style={{ paddingTop: 4 }}>{note.body}</T>}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 12 }}><Slip book={note.bookId} /><T as="small" name tone={color.soft} style={{ flex: 1 }}>{book ?? AWAY}</T></View>
          <NoteMeta note={note} />
        </View>
        <T as="title" accessibilityRole="header" style={{ fontSize: 24, lineHeight: 28, paddingTop: 24, paddingBottom: 12 }}>{isAlone(note.teachers) ? `Which ${one} is it?` : `Which ${one} did the teacher mean?`}</T>
        <FindText kind={kind} typed={typed} onType={setTyped} without={note.target} pick="Add to my note" onPick={(c) => void settle(c.key, c)} />
        {failed && <T as="small" tone={color.accent} accessibilityLiveRegion="polite" style={{ paddingTop: 12 }}>It couldn't be saved. Try again.</T>}
        <Pressable accessibilityRole="button" onPress={() => void settle(OWN, null)} style={({ pressed }) => ({ minHeight: 60, justifyContent: "center", marginTop: 16, opacity: pressed ? 0.6 : 1 })}>
          <T as="strong">None of these</T><T as="small" tone={color.soft}>Your note stays as it is, with your own words. You will not be asked again.</T>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
