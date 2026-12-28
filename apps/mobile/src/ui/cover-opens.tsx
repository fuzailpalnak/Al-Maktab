import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Pattern, Surface } from "./parts.tsx";
import { coverOf } from "./theme.ts";

/** The cover turns on its spine and the page is behind it. Once, when a book is taken from the shelf. */
export function CoverOpens({ id }: { id: number }) {
  const still = useReducedMotion(), at = useSharedValue(0), [gone, setGone] = useState(still);
  useEffect(() => { at.set(withTiming(1, { duration: 620, easing: Easing.bezier(0.5, 0.05, 0.3, 1) }, () => scheduleOnRN(setGone, true))); }, [at]);
  const style = useAnimatedStyle(() => ({ opacity: at.get() < 0.7 ? 1 : (1 - at.get()) / 0.3, transform: [{ perspective: 1400 }, { rotateY: `${-104 * at.get()}deg` }] }));
  if (gone) return null;
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, pointerEvents: "none" }}>
      <Animated.View style={[{ flex: 1, transformOrigin: "left center", backgroundColor: coverOf(id)[1] }, style]}><Surface tones={coverOf(id)} /><Pattern opacity={0.26} fade="corner" size={[390, 844]} /></Animated.View>
    </View>
  );
}
