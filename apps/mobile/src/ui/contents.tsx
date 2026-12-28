import type { StudyBook } from "@almaktab/contracts";
import { FlashList } from "@shopify/flash-list";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { depthsOf, subtitleOf, targetOf, type Note, type Row } from "../study/model.ts";
import { count, sectionTitle } from "../study/names.ts";
import { Fade, IconButton, T } from "./parts.tsx";
import { Screen } from "./screen.tsx";
import { Segment } from "./segment.tsx";
import { script, useColor } from "./theme.ts";

/** The sections: where the reader is, and those with notes. */
export function Contents({ book, rows, on, here, onOpen, onClose }: { book: StudyBook; rows: Row[]; on: Map<string, Note[]>; /** Key of the section being read */ here: string | undefined; onOpen: (row: number) => void; onClose: () => void }) {
  const color = useColor(), insets = useSafeAreaInsets(), [noted, setNoted] = useState(false);
  const sections = useMemo(() => {
    const depths = depthsOf(book.sections), made = new Map(book.sections.map((s, i) => [s.key, { section: s, depth: depths[i]!, index: -1, notes: 0 }]));
    rows.forEach((r, i) => { const m = made.get(r.section.key)!; if (m.index < 0) m.index = i; m.notes += on.get(targetOf(r))?.length ?? 0; });
    return [...made.values()].filter((s) => s.index >= 0);
  }, [book, rows, on]);
  const shown = noted ? sections.filter((s) => s.notes) : sections, at = shown.findIndex((s) => s.section.key === here);
  return (
    <Screen>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 8 }}>
        <T as="hero" style={{ flex: 1 }} accessibilityRole="header">Contents</T>
        <IconButton icon="close" label="Close contents" onPress={onClose} />
      </View>
      <FlashList key={String(noted)} data={shown} keyExtractor={(s) => s.section.key} initialScrollIndex={Math.max(0, at - 2)} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 120 + insets.bottom }}
        ListEmptyComponent={<T tone={color.soft} style={{ padding: 8 }}>No section has notes yet.</T>}
        renderItem={({ item: { section, depth, index, notes }, index: nth }) => {
          const { script: own, roman: printed } = sectionTitle(book, section), roman = printed || subtitleOf(section)?.text, current = section.key === here;
          const tone = current ? color.accent : depth ? color.soft : color.ink;
          return (
            <Pressable accessibilityRole="button" accessibilityState={{ selected: current }} onPress={() => onOpen(index)}
              style={({ pressed }) => ({ flexDirection: "row-reverse", alignItems: "center", gap: 12, minHeight: depth ? 56 : 64, paddingVertical: 4, paddingRight: 8 + Math.min(3, depth) * 20, paddingLeft: 8, backgroundColor: current || pressed ? color.accentTint : "transparent", borderTopWidth: nth && !depth ? 1 : 0, borderTopColor: color.line })}>
              <View style={{ flex: 1 }}>
                {own && <Text style={[script(own.lang, own.lang === "ur" ? (depth ? 15 : 17) : depth ? 18 : 20, !depth), { color: tone }]}>{own.text}</Text>}
                {!!roman && <T as={own ? "small" : "body"} tone={own ? color.soft : tone} style={{ textAlign: "right" }}>{roman}</T>}
              </View>
              {notes > 0 && <T as="smallStrong" tone={color.accent}>{count(notes, "note")}</T>}
            </Pressable>
          );
        }} />
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 40, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16), pointerEvents: "box-none" }}>
        <Fade /><Segment labels={["All sections", "With notes"]} second={noted} onChange={setNoted} />
      </View>
    </Screen>
  );
}
