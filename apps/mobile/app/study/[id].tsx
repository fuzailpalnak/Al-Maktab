import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStored } from "../../src/data/use.tsx";
import { byTarget, isReference, kindsOf, ownText, shownRows, stopsOf, targetOf, type Row } from "../../src/study/model.ts";
import { count, countBoth, plainTitle, textName } from "../../src/study/names.ts";
import { Loading } from "../../src/ui/loading.tsx";
import { Button, Fade, Header, rowStyle, Settle, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { TeacherStars } from "../../src/ui/teachers.tsx";
import { useTakeNotes } from "../../src/ui/take-notes.tsx";
import { color, script } from "../../src/ui/theme.ts";

/** Where studying a book begins: every text of it that has notes, in the order of the book; of all teachers, or of one. */
export default function StudyList() {
  const params = useLocalSearchParams<{ id: string }>(), id = Number(params.id), router = useRouter(), takeNotes = useTakeNotes(), insets = useSafeAreaInsets();
  const found = useStored(async (s) => { const notes = await s.notesForBook(id); return { notes, at: await s.recall<string>(`study:${id}`), book: await s.book(id, notes.map((n) => n.target)) }; }, [id]), book = found?.book;
  const [wanted, setOnly] = useState<string | null>(null);
  const names = useMemo(() => { const s = new Set(found?.notes.flatMap((n) => n.teachers)); return [...s]; }, [found]);
  const only = wanted && names.includes(wanted) ? wanted : null; // the last note under someone can be gone meanwhile
  const texts = useMemo(() => {
    if (!book || !found) return null;
    const on = byTarget(only ? found.notes.filter((n) => n.teachers.includes(only)) : found.notes), rows = shownRows(book, new Set(on.keys()));
    return stopsOf(rows, on, id).map((i, nth, all) => ({ row: rows[i]!, notes: on.get(targetOf(rows[i]!))!, teachers: names.filter((t) => on.get(targetOf(rows[i]!))!.some((n) => n.teachers.includes(t))), first: !nth || rows[all[nth - 1]!]!.section !== rows[i]!.section }));
  }, [book, found, names, only]);
  const at = texts?.findIndex((t) => targetOf(t.row) === found!.at) ?? -1, notes = new Set(texts?.flatMap((t) => t.notes.map((n) => n.id))).size; // one from another book can stand on two texts here
  const open = (row: Row) => router.push(`/read/${id}?study=1&at=${encodeURIComponent(targetOf(row))}${only ? `&only=${encodeURIComponent(only)}` : ""}`);
  return (
    <Screen wash="plain">
      {!(book && texts) && <Loading>Opening your notes…</Loading>}
      {book && texts && <Settle>
        <Header title={plainTitle(book.title, book.name)} {...(notes > 0 && { sub: `${count(notes, "note")} on ${count(texts.length, texts.every((t) => t.row.unit) ? "text" : "place")}` })} />
        {names.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingVertical: 4 }}>
          {[null, ...names].map((t) => <Button key={t ?? ""} look={t === only ? "on" : "quiet"} onPress={() => setOnly(t)}>{t ?? "All teachers"}</Button>)}
        </ScrollView>}
        <FlatList data={texts} keyExtractor={(t) => t.row.key} contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 140 }}
          ListEmptyComponent={<T tone={color.soft} style={{ paddingTop: 16 }}>There are no notes in this book yet. Take some first, and they will be here to study.</T>}
          renderItem={({ item: t, index }) => <TextRow {...t} notes={t.notes.length} references={t.notes.filter((n) => isReference(n, id, t.row.section.key)).length} several={names.length > 1} here={index === at} onPress={() => open(t.row)} />} />
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 44, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 20), pointerEvents: "box-none" }}>
          <Fade />
          {texts.length ? <Button look="main" big onPress={() => open(texts[Math.max(0, at)]!.row)}>{at < 0 ? "Start from the first" : `Continue, ${at + 1} of ${texts.length}`}</Button>
            : <Button look="main" big icon="edit" onPress={() => takeNotes(id, { replace: true })}>Take notes</Button>}
        </View>
      </Settle>}
    </Screen>
  );
}

function TextRow({ row, notes, references, teachers, several, first, here, onPress }: { row: Row; notes: number; /** Of them, those taken somewhere else */ references: number; teachers: string[]; /** The book has more than one */ several: boolean; /** The first of its section */ first: boolean; /** Where studying stopped */ here: boolean; onPress: () => void }) {
  const { unit, lang } = row, title = row.title.script;
  return (
    <View>
      {first && unit && (title ? <Text style={[script(title.lang, title.lang === "ur" ? 16 : 19, true), { color: color.soft, paddingTop: 12 }]}>{title.text}</Text> : <T as="strong" tone={color.soft} style={{ paddingTop: 20 }}>{row.title.roman}</T>)}
      <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ ...rowStyle, flexDirection: "column", alignItems: "stretch", gap: 0, paddingVertical: 12, opacity: pressed ? 0.6 : 1 })}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <T as="smallStrong" tone={color.accent}>{unit ? textName(unit, kindsOf(unit)) : "Title"}</T>
          {here && <View style={{ paddingHorizontal: 10, paddingVertical: 1, borderRadius: 12, backgroundColor: color.accentTint }}><T as="smallStrong" tone={color.accent}>You stopped here</T></View>}
          <T as="small" tone={references === notes ? color.refer : color.soft} style={{ flex: 1, textAlign: "right" }}>{countBoth(notes - references, references)}</T>
          {several && <TeacherStars names={teachers} size={22} />}
        </View>
        <Text numberOfLines={2} style={[script(lang, lang === "ar" ? 21 : lang === "ur" ? 16 : 15, !unit), { color: color.ink }]}>{unit ? ownText(unit) : title?.text ?? row.title.roman}</Text>
      </Pressable>
    </View>
  );
}
