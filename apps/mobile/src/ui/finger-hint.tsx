import { useEffect } from "react";
import { View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming } from "react-native-reanimated";
import { color } from "./theme.ts";

/** A fingertip on the first line, showing what to do: it presses, or slides to the left as Arabic runs. */
export function FingerHint({ slides }: { slides: boolean }) {
  const still = useReducedMotion(), at = useSharedValue(0);
  useEffect(() => {
    at.set(0);
    if (!still) at.set(withDelay(600, withRepeat(withTiming(1, { duration: slides ? 2200 : 1500, easing: Easing.inOut(Easing.quad) }), -1)));
  }, [at, slides, still]);
  const style = useAnimatedStyle(() => {
    const p = at.get();
    return slides ? { opacity: p < 0.15 ? p / 0.15 : p > 0.8 ? (1 - p) / 0.2 : 1, transform: [{ translateX: -150 * Math.min(1, p / 0.8) }, { scale: 1 }] }
      : { opacity: 1 - p, transform: [{ translateX: -110 }, { scale: 0.7 + 0.9 * p }] };
  });
  if (still) return null;
  return <View style={{ position: "absolute", top: 40, right: 28, pointerEvents: "none" }}><Animated.View style={[{ width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: color.accent, backgroundColor: "rgba(168,36,28,0.28)" }, style]} /></View>;
}
