import type { BottomTabBarProps } from "expo-router/js-tabs";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStored } from "../data/use.tsx";
import { Fade, Icon, Star, T } from "./parts.tsx";
import { color } from "./theme.ts";
import { touch } from "./touch.ts";

const TABS = [{ name: "index", label: "Books", icon: "book" }, { name: "notes", label: "Notes", icon: "note" }, { name: "revise", label: "Revise", icon: "cards" }] as const;

/** Three places, and a star that goes to the one you are in. Not there before the first book: nothing is in the others. */
export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets(), [width, setWidth] = useState(0);
  const books = useStored((s) => s.shelf(), []);
  const at = useSharedValue(state.index), each = width / TABS.length;
  useEffect(() => { at.set(withTiming(state.index, { duration: 320 })); }, [at, state.index]);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: each * (at.get() + 0.5) - 22 }] }), [each]);
  if (!books?.length) return null;
  return (
    <View style={{ marginTop: -32, paddingTop: 32, paddingBottom: Math.max(insets.bottom, 8), alignItems: "center", pointerEvents: "box-none" }}>
      <Fade height={36} />
      <View accessibilityRole="tablist" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: "row", width: "100%", maxWidth: 480, paddingHorizontal: 0 }}>
        {width > 0 && <Animated.View style={[{ position: "absolute", left: 0, top: 2 }, moved]}><Star size={44} fill={color.place} /></Animated.View>}
        {TABS.map(({ name, label, icon }) => {
          const route = state.routes.find((r) => r.name === name)!, here = state.routes[state.index]!.key === route.key, tone = here ? color.accent : color.soft;
          return (
            <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: here }} accessibilityLabel={label} style={{ flex: 1, height: 64, alignItems: "center", paddingTop: 12, gap: 3 }}
              onPress={() => { const e = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true }); if (!here && !e.defaultPrevented) { touch.tick(); navigateToTab(route.key); } }}>
              <Icon name={icon} size={24} tone={tone} /><T as="smallStrong" tone={tone}>{label}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
