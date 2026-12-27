import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStore, useStored } from "../../src/data/use.tsx";
import { count, initial, month, tally, titleOf } from "../../src/study/names.ts";
import { Button, Icon, IconButton, inputStyle, Panel, Pattern, rowStyle, Star, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color, coverOf, script } from "../../src/ui/theme.ts";

/** One book: study everything noted in it, go on with a professor, or start with a new one. */
export default function BookScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const router = useRouter(), store = useStore(), insets = useSafeAreaInsets();
  const book = useStored(async (s) => (await s.shelf()).find((b) => b.id === id) ?? null, [id]);
  const notebooks = useStored((s) => s.notebooks(id), [id]);
  const professors = useStored((s) => s.professors(), []);
  const [name, setName] = useState("");
  if (!book || !notebooks) return <Screen>{null}</Screen>;
  const { script: own, roman } = titleOf(book.title, book.name);
  const start = async (professor: string) => {
    const notebook = await store.start(id, professor);
    setName("");
    router.push(`/read/${id}?notebook=${notebook}`);
  };
  const about = tally(book.notes, book.professors, book.linked);
  return (
    <Screen top={false}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={{ backgroundColor: coverOf(id), overflow: "hidden", paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 20 }}>
          <Pattern opacity={0.18} />
          <IconButton icon="back" label="Back" tone="#FFFFFF" fill="rgba(255,255,255,0.16)" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
          {own && <Text style={[script(own.lang, 28), { color: "#FFFFFF" }]}>{own.text}</Text>}
          {!!roman && <T as="title" tone="#FFFFFF" style={{ paddingTop: 8 }} accessibilityRole="header">{roman}</T>}
        </View>
        <ScrollView contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled">
          {!!about && <Panel style={{ marginBottom: 24 }}>
            <Pressable accessibilityRole="button" onPress={() => router.push(`/read/${id}`)} style={{ padding: 22, paddingBottom: 12 }}>
              <T as="title" tone={color.onDark}>Study all my notes</T>
              <T as="small" tone={color.onDarkSoft} style={{ paddingTop: 2 }}>{about}</T>
            </Pressable>
            <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 22, paddingBottom: 20 }}>
              <Button onPress={() => router.push(`/read/${id}`)}>Open</Button>
              <Button look="dark" style={{ backgroundColor: "#3A3531" }} onPress={() => router.push(`/revise/${id}`)}>Revise</Button>
            </View>
          </Panel>}
          {notebooks.length > 0 && <T as="title">Continue taking notes</T>}
          {notebooks.map((n) => (
            <Pressable key={n.id} accessibilityRole="button" onPress={() => router.push(`/read/${id}?notebook=${n.id}`)} style={{ ...rowStyle, minHeight: 80 }}>
              <Star size={46}>{initial(n.professor)}</Star>
              <View style={{ flex: 1 }}><T as="strong">{n.professor}</T><T as="small" tone={color.soft}>{month(n.startedAt)}, {n.notes ? count(n.notes, "note") : "no notes yet"}</T></View>
              <Icon name="next" />
            </Pressable>
          ))}
          {!notebooks.length && !about && <T tone={color.soft}>Write the professor's name below to start your first notes on this book.</T>}
        </ScrollView>
        <View style={{ backgroundColor: color.card, borderTopWidth: 1, borderTopColor: color.line, paddingTop: 14, paddingBottom: Math.max(insets.bottom, 20), gap: 12 }}>
          <T as="title" style={{ paddingHorizontal: 20 }}>Start new notes with</T>
          {!!professors?.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
            {professors.map((p) => <Button key={p} onPress={() => void start(p)}>{p}</Button>)}
          </ScrollView>}
          <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 20 }}>
            <TextInput style={[inputStyle, { flex: 1, minWidth: 0 }]} placeholder={professors?.length ? "Another professor" : "Professor's name"} placeholderTextColor={color.soft} value={name} onChangeText={setName}
              accessibilityLabel="Professor's name" returnKeyType="go" onSubmitEditing={() => name.trim() && void start(name)} />
            <Button look="main" big disabled={!name.trim()} onPress={() => void start(name)}>Start</Button>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}
