import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStore, useStored } from "../../src/data/use.tsx";
import { ALONE, count, initial, month, tally, titleOf, withWhom } from "../../src/study/names.ts";
import { Button, Icon, IconButton, inputStyle, OwnTitle, Pattern, Rise, rowStyle, Star, Surface, T } from "../../src/ui/parts.tsx";
import { LightBar, Screen } from "../../src/ui/screen.tsx";
import { color, coverOf } from "../../src/ui/theme.ts";

/** One book. New: who teaches it? Otherwise: go on, study everything noted in it, revise, or start with another professor. */
export default function BookScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const router = useRouter(), store = useStore(), insets = useSafeAreaInsets();
  const found = useStored(async (s) => ({ book: (await s.shelf()).find((b) => b.id === id), notebooks: await s.notebooks(id), professors: await s.professors(), texts: (await s.toRevise()).books.get(id) ?? 0, last: (await s.resume())?.notebook }), [id]);
  const [name, setName] = useState(""), [asking, setAsking] = useState(false);
  if (!found?.book) return <Screen>{null}</Screen>;
  const { book, notebooks, texts, last } = found, { script: own, roman } = titleOf(book.title, book.name);
  const start = async (professor: string) => {
    const notebook = await store.start(id, professor);
    setName(""); setAsking(false);
    router.push(`/read/${id}?notebook=${notebook}`);
  };
  const about = tally(book.notes, book.professors, book.linked), fresh = !notebooks.length;
  const now = notebooks.find((n) => n.id === last?.id) ?? notebooks[0], others = found.professors.filter((p) => p !== ALONE);
  const ask = (
    <View style={{ gap: 12 }}>
      {others.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
        {others.map((p) => <Button key={p} onPress={() => void start(p)}>{p}</Button>)}
      </ScrollView>}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput style={[inputStyle, { flex: 1, minWidth: 0 }]} placeholder={others.length ? "Another professor" : "Professor's name"} placeholderTextColor={color.soft} value={name} onChangeText={setName}
          accessibilityLabel="Professor's name" returnKeyType="go" autoFocus={asking} onSubmitEditing={() => name.trim() && void start(name)} />
        {!fresh && <Button look="main" big disabled={!name.trim()} onPress={() => void start(name)}>Start</Button>}
      </View>
      {!notebooks.some((n) => n.professor === ALONE) && <Button look="bare" tone={color.accent} style={{ alignSelf: "flex-start" }} onPress={() => void start(ALONE)}>I'm studying on my own</Button>}
    </View>
  );
  return (
    <Screen top={false}>
      <LightBar />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={{ overflow: "hidden", paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 24 }}>
          <Surface tones={coverOf(id)} /><Pattern opacity={0.28} fade="corner" size={[390, 230]} />
          <IconButton icon="back" label="Back" tone="#FFFFFF" fill="rgba(0,0,0,0.2)" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
          {own && <OwnTitle title={book.title} name={book.name} size={30} />}
          {!!roman && <T as="title" tone="#FFFFFF" style={{ paddingTop: 8, paddingLeft: 4 }} accessibilityRole="header">{roman}</T>}
        </View>
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
          {fresh ? <Rise style={{ paddingTop: 12 }}>
            <T as="title">Who is teaching you this book?</T>
            <T tone={color.soft} style={{ paddingTop: 8, paddingBottom: 20 }}>Notes are kept per professor, so you can study the same book again with someone else.</T>
            {ask}
            {!!about && <Button look="tint" style={{ alignSelf: "flex-start", marginTop: 24 }} onPress={() => router.push(`/read/${id}`)}>{`Study ${about}`}</Button>}
          </Rise> : <>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <Tile icon="book" title="Study all my notes" sub={about || "No notes yet"} onPress={() => router.push(`/read/${id}`)} />
              <Tile icon="cards" title="Revise" sub={texts ? count(texts, "text") : "Nothing yet"} onPress={() => router.push(`/revise/${id}`)} />
            </View>
            <T as="title" style={{ paddingTop: 32 }}>My professors</T>
            {notebooks.map((n) => (
              <Pressable key={n.id} accessibilityRole="button" onPress={() => router.push(`/read/${id}?notebook=${n.id}`)} style={{ ...rowStyle, minHeight: 76 }}>
                <Star size={46}>{initial(n.professor)}</Star>
                <View style={{ flex: 1 }}><T as="strong">{n.professor}</T><T as="small" tone={color.soft}>{month(n.startedAt)}, {n.notes ? count(n.notes, "note") : "no notes yet"}</T></View>
                <Icon name="next" />
              </Pressable>
            ))}
            {asking ? <Rise style={{ paddingTop: 16 }}>{ask}</Rise>
              : <Pressable accessibilityRole="button" onPress={() => setAsking(true)} style={{ flexDirection: "row", alignItems: "center", gap: 16, minHeight: 76 }}>
                <View style={{ width: 46, alignItems: "center" }}><Icon name="plus" size={22} tone={color.accent} /></View><T as="strong" tone={color.accent}>New professor</T>
              </Pressable>}
          </>}
        </ScrollView>
        {(fresh || !asking) && <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 20) }}>
          {now ? <Button look="main" big icon="edit" onPress={() => router.push(`/read/${id}?notebook=${now.id}`)}>{now.professor === ALONE ? "Continue my notes" : `Continue ${withWhom(now.professor).replace("With", "with")}`}</Button>
            : <Button look="main" big disabled={!name.trim()} onPress={() => void start(name)}>Start taking notes</Button>}
        </View>}
      </KeyboardAvoidingView>
    </Screen>
  );
}
function Tile({ icon, title, sub, onPress }: { icon: "book" | "cards"; title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ flex: 1, padding: 16, borderRadius: 20, backgroundColor: color.sunk, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
      <Icon name={icon} size={24} tone={color.accent} /><T as="strong" style={{ paddingTop: 12 }}>{title}</T><T as="small" tone={color.soft}>{sub}</T>
    </Pressable>
  );
}
