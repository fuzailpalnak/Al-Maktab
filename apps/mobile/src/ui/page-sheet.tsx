import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { SlideInDown, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Over } from "./over.tsx";
import { Icon, IconButton, sheet, T } from "./parts.tsx";
import { Segment } from "./segment.tsx";
import { touch } from "./touch.ts";
import { font, SIZES, useColor, type Page } from "./theme.ts";

/** From the bottom: how the page looks. The book stays in full light above it, and changes with every touch. */
export function PageSheet({ page, onPage, onClose }: { page: Page; onPage: (page: Page) => void; onClose: () => void }) {
  const color = useColor(), insets = useSafeAreaInsets(), [now, setNow] = useState(page); // shown at once, while it is being kept
  const set = (next: Partial<Page>) => { const all = { ...now, ...next }; setNow(all); onPage(all); };
  return (
    <Over clear onClose={onClose}>
      <Animated.View entering={SlideInDown.duration(260)} accessibilityViewIsModal style={{ ...sheet, backgroundColor: color.card, paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 16) + 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48 }}>
          <T as="title" style={{ flex: 1, fontSize: 24, lineHeight: 28 }} accessibilityRole="header">Text and page</T>
          <IconButton icon="close" label="Close" fill="transparent" tone={color.soft} style={{ marginRight: -12 }} onPress={onClose} />
        </View>
        <Sizes size={now.size} onSize={(size) => set({ size })} />
        <T as="smallStrong" tone={color.soft} style={{ paddingTop: 20, paddingBottom: 8 }}>Under the Arabic</T>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Also on={now.ur} onPress={() => set({ ur: !now.ur })}>Urdu</Also>
          <Also on={now.en} onPress={() => set({ en: !now.en })}>Roman</Also>
        </View>
        <T as="smallStrong" tone={color.soft} style={{ paddingTop: 20, paddingBottom: 8 }}>Page</T>
        <Segment labels={["Day", "Night"]} second={now.night} onChange={(night) => set({ night })} />
      </Animated.View>
    </Over>
  );
}

/** One of two that can both be on. */
function Also({ on, onPress, children }: { on: boolean; onPress: () => void; children: string }) {
  const color = useColor();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} onPress={() => { touch.tick(); onPress(); }}
      style={({ pressed }) => ({ flex: 1, height: 56, borderRadius: 28, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: on ? color.accentTint : color.button, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: on ? 0 : 2, borderColor: color.soft, backgroundColor: on ? color.accent : "transparent" }}>
        {on && <Icon name="check" size={14} tone={color.onChoice} />}
      </View>
      <T as="strong" tone={on ? color.accent : color.ink}>{children}</T>
    </Pressable>
  );
}

const THUMB = 28, LAST = SIZES.length - 1;
/** The height of the letters, in steps: slide, tap a step, or tap the letter at either end. */
function Sizes({ size, onSize }: { size: number; onSize: (size: number) => void }) {
  const color = useColor(), at = Math.max(0, SIZES.indexOf(size)), [width, setWidth] = useState(0), x = useSharedValue(at);
  useEffect(() => { x.set(withTiming(at, { duration: 160 })); }, [at, x]);
  const room = Math.max(0, width - THUMB), go = (to: number) => { const next = Math.min(LAST, Math.max(0, to)); if (next !== at) { touch.tick(); onSize(SIZES[next]!); } };
  const step = useRef(go), under = (left: number) => Math.round(((left - THUMB / 2) / (room || 1)) * LAST);
  step.current = go;
  const pan = usePanGesture({ runOnJS: true, minDistance: 0, onBegin: (e) => step.current(under(e.x)), onUpdate: (e) => step.current(under(e.x)) });
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: (room * x.get()) / LAST }] }), [room]);
  const line = useAnimatedStyle(() => ({ width: (room * x.get()) / LAST }), [room]);
  const end = (by: number, label: string, letter: number) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !SIZES[at + by] }} disabled={!SIZES[at + by]} onPress={() => go(at + by)}
      style={({ pressed }) => ({ width: 44, height: 56, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.5 : 1 })}>
      <Text style={{ fontFamily: font.arabic, fontSize: letter, lineHeight: 56, color: color.ink }}>ع</Text>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: -8 }}>
      {end(-1, "Smaller text", 20)}
      <GestureDetector gesture={pan} touchAction="none" userSelect="none">
        <View collapsable={false} accessible accessibilityRole="adjustable" accessibilityLabel="Text size" accessibilityValue={{ min: 1, max: SIZES.length, now: at + 1 }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]} onAccessibilityAction={(e) => go(at + (e.nativeEvent.actionName === "increment" ? 1 : -1))}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flex: 1, height: 56, justifyContent: "center" }}>
          <View style={{ position: "absolute", left: THUMB / 2, right: THUMB / 2, height: 4, borderRadius: 2, backgroundColor: color.line }} />
          <Animated.View style={[{ position: "absolute", left: THUMB / 2, height: 4, borderRadius: 2, backgroundColor: color.accent }, line]} />
          <View style={{ position: "absolute", left: THUMB / 2 - 4, right: THUMB / 2 - 4, flexDirection: "row", justifyContent: "space-between" }}>
            {SIZES.map((s, i) => <View key={s} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: i <= at ? color.accent : color.line }} />)}
          </View>
          <Animated.View style={[{ width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: color.accent, borderWidth: 4, borderColor: color.card, boxShadow: "0 2px 8px rgba(60,30,20,0.28)" }, thumb]} />
        </View>
      </GestureDetector>
      {end(1, "Larger text", 34)}
    </View>
  );
}
