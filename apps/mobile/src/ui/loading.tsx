import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import Animated, { Easing, FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { PointStar, T } from "./parts.tsx";
import { useColor } from "./theme.ts";

/** The star with three points lit, going round. It stands still when the phone asks for less motion; then the words say it. */
export function StarSpinner({ size = 56 }: { size?: number }) {
  const still = useReducedMotion(), turn = useSharedValue(0);
  useEffect(() => { if (!still) turn.set(withRepeat(withTiming(360, { duration: 1600, easing: Easing.linear }), -1)); }, [still, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));
  return <Animated.View style={[{ width: size, height: size }, style]}><PointStar size={size} lit={3} /></Animated.View>;
}

/** Stands in for a screen until it can be shown. Not there for the first moment: most screens need no longer than that. */
export function Loading({ children = "One moment…" }: { children?: string }) {
  const color = useColor();
  return (
    <Animated.View entering={FadeIn.delay(300).duration(250)} accessible accessibilityRole="progressbar" accessibilityLabel={children} accessibilityLiveRegion="polite" style={{ flex: 1, minHeight: 240, alignItems: "center", justifyContent: "center", gap: 20, padding: 32 }}>
      <StarSpinner /><T tone={color.soft} style={{ textAlign: "center" }}>{children}</T>
    </Animated.View>
  );
}
/** The same in one line, beside what is there already. */
export function Working({ children }: { children: string }) {
  const color = useColor();
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={children} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 32 }}><ActivityIndicator size="small" color={color.accent} /><T as="small" tone={color.soft}>{children}</T></View>;
}
