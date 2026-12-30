import { FlashList } from "@shopify/flash-list";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { PartHere, ShamelaBook } from "../data/store.ts";
import { useGetting, useShamela } from "../data/use.tsx";
import type { Chapter } from "../study/shamela.ts";
import { Button, IconButton, T } from "./parts.tsx";
import { Screen } from "./screen.tsx";
import { script, useColor } from "./theme.ts";

interface Line { chapter: Chapter; depth: number; key: string; /** Its last page */ to: number; here: boolean; current: boolean }
interface Props { book: ShamelaBook; parts: PartHere[]; /** The page being read */ here: number | null; onOpen: (to: { page: number; title: string }, lastPage: number) => void; onClose: () => void }
/** The contents of a long book of Shamela, and which chapters are on the phone. */
export function Chapters({ book, parts, here, onOpen, onClose }: Props) {
  const color = useColor(), insets = useSafeAreaInsets(), shamela = useShamela(), getting = useGetting(book.id);
  const [inside, setInside] = useState<Record<number, Chapter[] | "coming">>({}), [failed, setFailed] = useState("");
  const lines = useMemo(() => {
    const out: Line[] = [];
    const add = (chapters: Chapter[], depth: number, end: number, way: string) => chapters.forEach((chapter, i) => {
      const to = Math.max(chapter.page, (chapters.slice(i + 1).find((c) => c.page > chapter.page)?.page ?? end + 1) - 1), key = `${way}/${i}`;
      out.push({ chapter, depth, key, to, here: parts.every((p) => p.here || p.end < chapter.page || p.page > to), current: here !== null && here >= chapter.page && here <= to });
      const more = chapter.node === null ? undefined : inside[chapter.node];
      if (Array.isArray(more)) add(more, depth + 1, to, key);
    });
    add(book.chapters.length ? book.chapters : [{ title: book.title.ar ?? book.name, page: 1, node: null }], 0, book.pageCount, "");
    return out;
  }, [book, parts, here, inside]);
  const all = parts.every((p) => p.here), far = Math.floor((getting?.far ?? parts.reduce((n, p) => n + (p.here ? p.end - p.page + 1 : 0), 0) / book.pageCount) * 100);
  const toggle = async (node: number) => {
    setFailed("");
    if (inside[node]) { setInside(({ [node]: _, ...rest }) => rest); return; }
    setInside((now) => ({ ...now, [node]: "coming" }));
    try { const found = await shamela.inside(book.id, node); setInside((now) => ({ ...now, [node]: found })); } catch (e) { setFailed((e as Error).message); setInside(({ [node]: _, ...rest }) => rest); }
  };
  const says = failed || (all ? "The whole book is on your phone." : getting && !getting.failed ? `Getting the whole book, ${far}% is here. You can read meanwhile.`
    : getting ? `It stopped at ${far}%. Tap Get all to go on.` : parts.some((p) => p.here) ? "What you open stays on your phone." : "Tap a chapter to get it. It stays on your phone.");
  const at = lines.findIndex((l) => l.current);
  return (
    <Screen>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 8 }}>
        <T as="hero" style={{ flex: 1 }} accessibilityRole="header">Contents</T>
        <IconButton icon="close" label="Close contents" onPress={onClose} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 20, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: color.line }}>
        <T as="small" tone={failed ? color.accent : color.soft} style={{ flex: 1 }} accessibilityLiveRegion="polite">{says}</T>
        {!all && <Button busy={!!getting && !getting.failed} onPress={() => void shamela.all(book.id)}>Get all</Button>}
      </View>
      <FlashList data={lines} keyExtractor={(l) => l.key} initialScrollIndex={Math.max(0, at - 2)} extraData={{ inside, color }} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24 + insets.bottom }}
        renderItem={({ item: { chapter, depth, to, here, current } }) => {
          const { node } = chapter, open = node === null ? undefined : inside[node];
          return (
            <View style={{ flexDirection: "row-reverse", alignItems: "center", borderBottomWidth: 1, borderBottomColor: color.line, backgroundColor: current ? color.accentTint : "transparent" }}>
              <Pressable accessibilityRole="button" accessibilityLabel={`${chapter.title}. ${here ? "On your phone" : "Get"}`} onPress={() => onOpen(chapter, to)}
                style={({ pressed }) => ({ flex: 1, flexDirection: "row-reverse", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 4, paddingRight: 8 + Math.min(3, depth) * 20, paddingLeft: 8, opacity: pressed ? 0.6 : 1 })}>
                <Text style={[script("ar", depth ? 18 : 20), { flex: 1, color: current ? color.accent : depth ? color.soft : color.ink }]}>{chapter.title}</Text>
                <T as="smallStrong" tone={here ? color.soft : color.accent}>{here ? "On your phone" : "Get"}</T>
              </Pressable>
              {open === "coming" ? <View style={{ width: 44 }}><ActivityIndicator accessibilityLabel="Getting what is inside" size="small" color={color.accent} /></View>
                : node !== null ? <IconButton icon={open ? "up" : "down"} label={open ? `Close ${chapter.title}` : `What is inside ${chapter.title}`} fill="transparent" tone={color.soft} onPress={() => void toggle(node)} /> : <View style={{ width: 44 }} />}
            </View>
          );
        }} />
    </Screen>
  );
}
