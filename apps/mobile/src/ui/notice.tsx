import type { ReactNode } from "react";
import { View } from "react-native";
import Animated, { SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ShelfBook } from "../data/store.ts";
import { plainTitle } from "../study/names.ts";
import { Over } from "./over.tsx";
import { Icon, sheet, Star, T, type IconName } from "./parts.tsx";
import { color } from "./theme.ts";

/** From the bottom: something to know about one book, and what can be done. The buttons are its children. */
export function Notice({ icon, title, book, text, failed, onClose, children }: { icon: IconName; title: string; book: ShelfBook; text: string; /** What went wrong */ failed?: string; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Over onClose={onClose}>
      <Animated.View entering={SlideInDown.duration(260)} accessibilityViewIsModal style={{ ...sheet, paddingHorizontal: 24, paddingTop: 28, paddingBottom: Math.max(insets.bottom, 16) + 12 }}>
        <View style={{ alignItems: "center" }}><Star size={72} fill={color.accentTint}><Icon name={icon} size={28} tone={color.accent} /></Star></View>
        <T as="title" accessibilityRole="header" style={{ textAlign: "center", paddingTop: 20 }}>{title}</T>
        <T as="strong" name style={{ paddingTop: 8, alignSelf: "center" }}>{plainTitle(book.title, book.name)}</T>
        <T tone={color.soft} style={{ textAlign: "center", paddingTop: 16 }}>{text}</T>
        {!!failed && <T tone={color.accent} accessibilityLiveRegion="polite" style={{ textAlign: "center", paddingTop: 12 }}>{failed}</T>}
        <View style={{ gap: 12, paddingTop: 28 }}>{children}</View>
      </Animated.View>
    </Over>
  );
}
