import { useState } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import Animated, { SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Bookmark } from "../data/store.ts";
import { Over } from "./over.tsx";
import { Button, Icon, IconButton, sheet, T } from "./parts.tsx";
import { script, useColor } from "./theme.ts";
import { touch } from "./touch.ts";

interface Props { /** In the order of the book */ marks: Bookmark[]; /** The place in sight, which can be added */ here: Bookmark; onAdd: (b: Bookmark) => void; onRemove: (b: Bookmark) => void; onGo: (b: Bookmark) => void; onClose: () => void }
/** From the bottom: the places marked in this book, one tap away, and the one in sight to be added. */
export function Bookmarks({ marks, here, onAdd, onRemove, onGo, onClose }: Props) {
  const color = useColor(), insets = useSafeAreaInsets(), { height } = useWindowDimensions(), has = marks.some((b) => b.row === here.row), [removed, setRemoved] = useState<Bookmark | null>(null);
  return (
    <Over clear onClose={onClose}>
      <Animated.View testID="bookmarks" entering={SlideInDown.duration(260)} accessibilityViewIsModal style={{ ...sheet, backgroundColor: color.card, paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 16) + 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48 }}>
          <T as="title" style={{ flex: 1, fontSize: 24, lineHeight: 28 }} accessibilityRole="header">Bookmarks</T>
          <IconButton icon="close" label="Close" fill="transparent" tone={color.soft} style={{ marginRight: -12 }} onPress={onClose} />
        </View>
        {marks.length ? <ScrollView style={{ flexGrow: 0, maxHeight: height * 0.4 }}>
          {marks.map((b) => (
            <View key={b.row} style={{ flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: color.line }}>
              <Pressable testID="bookmark" accessibilityRole="button" accessibilityLabel={`Go to ${b.heading || b.text}`} onPress={() => { touch.tick(); onGo(b); }} style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
                <Icon name="bookmark" tone={color.accent} solid /><View style={{ flex: 1 }}><Place of={b} /></View>
              </Pressable>
              <IconButton icon="bin" label="Remove this bookmark" fill="transparent" tone={color.soft} style={{ marginRight: -12 }} onPress={() => { setRemoved(b); onRemove(b); }} />
            </View>
          ))}
        </ScrollView> : !removed && <T tone={color.soft} style={{ paddingBottom: 8 }}>No bookmarks in this book yet. Add one, and a tap on it here brings you back to that place.</T>}
        {removed && !marks.some((b) => b.row === removed.row) && <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><T as="small" style={{ flex: 1 }}>Bookmark removed</T><Button look="bare" tone={color.accent} onPress={() => { onAdd(removed); setRemoved(null); }}>Undo</Button></View>}
        <View style={{ marginTop: 16, padding: 16, borderRadius: 20, backgroundColor: color.sunk }}>
          <T as="small" tone={color.soft}>{has ? "You are here. This place has a bookmark" : "You are here"}</T>
          <Place of={here} />
          {!has && <Button look="main" big icon="bookmark" style={{ marginTop: 12 }} onPress={() => { touch.kept(); setRemoved(null); onAdd(here); }}>Bookmark this place</Button>}
        </View>
        <T as="small" tone={color.soft} style={{ paddingTop: 12 }}>Bookmarks stay on this phone. They are not backed up.</T>
      </Animated.View>
    </Over>
  );
}
function Place({ of: b }: { of: Bookmark }) {
  const color = useColor(), line = (text: string, lang: string, tone: string, bold: boolean) => <Text numberOfLines={1} style={[script(lang, lang === "ur" ? 15 : lang === "ar" ? 19 : 15, bold), { color: tone }]}>{text}</Text>;
  return <>{!!b.heading && line(b.heading, b.headingLang, color.ink, true)}{!!b.text && line(b.text, b.lang, b.heading ? color.soft : color.ink, false)}</>;
}
