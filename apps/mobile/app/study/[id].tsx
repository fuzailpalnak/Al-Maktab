import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStored } from "../../src/data/use.tsx";
import { byTarget, kindsOf, ownText, shownRows, stopsOf, targetOf, type Row } from "../../src/study/model.ts";
import { count, plainTitle, textName } from "../../src/study/names.ts";
import { CoverOpens } from "../../src/ui/cover-opens.tsx";
import { Loading } from "../../src/ui/loading.tsx";
import { Button, Fade, Header, rowStyle, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color, script } from "../../src/ui/theme.ts";

/** Where studying a book begins: every text of it that has notes, in the order of the book. */
export default function StudyList() {
  const params = useLocalSearchParams<{ id: string; cover?: string }>(), id = Number(params.id), router = useRouter(), insets = useSafeAreaInsets();
  const book = useStored((s) => s.book(id), [id]);
  const found = useStored(async (s) => ({ notes: await s.notesForBook(id), at: await s.recall<string>(`study:${id}`) }), [id]);
  const texts = useMemo(() => {
    if (!book || !found) return null;
    const on = byTarget(found.notes), rows = shownRows(book, new Set(on.keys()));
    return stopsOf(rows, on).map((i, nth, all) => ({ row: rows[i]!, notes: on.get(targetOf(rows[i]!))!.length, first: !nth || rows[all[nth - 1]!]!.section !== rows[i]!.section }));
  }, [book, found]);
  const at = texts?.findIndex((t) => targetOf(t.row) === found!.at) ?? -1, notes = texts?.reduce((n, t) => n + t.notes, 0) ?? 0;
  const open = (row: Row) => router.push(`/read/${id}?study=1&at=${encodeURIComponent(targetOf(row))}`);
  return (
    <Screen wash="plain">
      {!(book && texts) && <Loading>Opening your notes…</Loading>}
      {book && texts && <>
        <Header title={plainTitle(book.title, book.name)} {...(notes > 0 && { sub: `${count(notes, "note")} on ${count(texts.length, texts.every((t) => t.row.unit) ? "text" : "place")}` })} />
        <FlatList data={texts} keyExtractor={(t) => t.row.key} contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 140 }}
          ListEmptyComponent={<T tone={color.soft} style={{ paddingTop: 16 }}>There are no notes in this book yet. Take some first, and they will be here to study.</T>}
          renderItem={({ item: t, index }) => <TextRow {...t} here={index === at} onPress={() => open(t.row)} />} />
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 44, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 20), pointerEvents: "box-none" }}>
          <Fade />
          {texts.length ? <Button look="main" big onPress={() => open(texts[Math.max(0, at)]!.row)}>{at < 0 ? "Start from the first" : `Continue, ${at + 1} of ${texts.length}`}</Button>
            : <Button look="main" big icon="edit" onPress={() => router.replace(`/read/${id}?ask=1`)}>Take notes</Button>}
        </View>
      </>}
      {!!params.cover && <CoverOpens id={id} />}
    </Screen>
  );
}

function TextRow({ row, notes, first, here, onPress }: { row: Row; notes: number; /** The first of its section */ first: boolean; /** Where studying stopped */ here: boolean; onPress: () => void }) {
  const { unit, lang } = row, title = row.title.script;
  return (
    <View>
      {first && unit && (title ? <Text style={[script(title.lang, title.lang === "ur" ? 16 : 19, true), { color: color.soft, paddingTop: 12 }]}>{title.text}</Text> : <T as="strong" tone={color.soft} style={{ paddingTop: 20 }}>{row.title.roman}</T>)}
      <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ ...rowStyle, flexDirection: "column", alignItems: "stretch", gap: 0, paddingVertical: 12, opacity: pressed ? 0.6 : 1 })}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <T as="smallStrong" tone={color.accent}>{unit ? textName(unit, kindsOf(unit)) : "Title"}</T>
          {here && <View style={{ paddingHorizontal: 10, paddingVertical: 1, borderRadius: 12, backgroundColor: color.accentTint }}><T as="smallStrong" tone={color.accent}>You stopped here</T></View>}
          <T as="small" tone={color.soft} style={{ flex: 1, textAlign: "right" }}>{count(notes, "note")}</T>
        </View>
        <Text numberOfLines={2} style={[script(lang, lang === "ar" ? 21 : lang === "ur" ? 16 : 15, !unit), { color: color.ink }]}>{unit ? ownText(unit) : title?.text ?? row.title.roman}</Text>
      </Pressable>
    </View>
  );
}
