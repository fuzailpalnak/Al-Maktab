import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { Rubric, STAR, T } from "./parts.tsx";
import { color } from "./theme.ts";

const SIZE = 132, SIDE = SIZE / Math.SQRT2, GAP = (SIZE - SIDE) / 2;
const square = { position: "absolute", left: GAP, top: GAP, width: SIDE, height: SIDE, backgroundColor: color.paper } as const;

/** The star as the splash leaves it, with room for something in its opening. */
export const Mark = ({ children }: { children?: ReactNode }) => (
  <View style={{ width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center" }}>
    <View style={square} /><View style={[square, { transform: [{ rotate: "45deg" }] }]} />
    <View style={{ position: "absolute", left: 24, top: 24 }}><Svg width={84} height={84} viewBox="0 0 100 100"><Path d={STAR} fill={color.accent} /></Svg></View>
    {children}
  </View>
);
/** Whether the splash has made way: signing in waits for it, to carry on from its last picture. */
export const SplashGone = createContext(false);
export const useSplashGone = () => use(SplashGone);

/**
 * Takes over from the phone's own splash, which shows the same star: one of its two squares makes a quarter
 * turn, so the star closes and opens again, and the app stands behind it. `ready` is when there is an app to show.
 * How it ends is how `app/sign-in.tsx` begins: change the places of star and words in both.
 */
export function Splash({ ready, onGone }: { ready: boolean; onGone?: () => void }) {
  const [gone, setGone] = useState(false), [played, setPlayed] = useState(false);
  const turn = useSharedValue(0), away = useSharedValue(0);
  useEffect(() => { turn.set(withTiming(1, { duration: 900, easing: Easing.bezier(0.5, 0, 0.2, 1) }, (done) => { if (done) scheduleOnRN(setPlayed, true); })); }, [turn]);
  useEffect(() => { if (ready && played) away.set(withDelay(350, withTiming(1, { duration: 320 }, (done) => { if (done) scheduleOnRN(setGone, true); }))); }, [ready, played, away]);
  useEffect(() => { if (gone) onGone?.(); }, [gone]);
  const all = useAnimatedStyle(() => ({ opacity: 1 - away.get() }));
  const grown = useAnimatedStyle(() => ({ transform: [{ scale: 0.62 + 0.38 * turn.get() }] }));
  const turned = useAnimatedStyle(() => ({ transform: [{ rotate: `${45 + 90 * turn.get()}deg` }] }));
  // the opening shuts while the squares lie on each other, or its points would stick out
  const opening = useAnimatedStyle(() => ({ transform: [{ scale: Math.abs(1 - 2 * turn.get()) }] }));
  if (gone) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", backgroundColor: color.accent }, all]} accessibilityLabel="Al-Maktab">
      <Animated.View entering={FadeIn.duration(500)} style={StyleSheet.absoluteFill}><Rubric /></Animated.View>
      <Animated.View style={[{ width: SIZE, height: SIZE }, grown]}>
        <View style={square} /><Animated.View style={[square, turned]} />
        <Animated.View style={[{ position: "absolute", left: 24, top: 24 }, opening]}><Svg width={84} height={84} viewBox="0 0 100 100"><Path d={STAR} fill={color.accent} /></Svg></Animated.View>
      </Animated.View>
      <View style={{ position: "absolute", top: "50%", paddingTop: SIZE / 2 + 28, alignItems: "center" }}>
        <Animated.View entering={FadeInDown.delay(500).duration(400)}><T as="hero" tone={color.onAccent}>Al-Maktab</T></Animated.View>
        <Animated.View entering={FadeInDown.delay(620).duration(400)}><T tone={color.onAccent} style={{ paddingTop: 4 }}>Your notes, kept with the text</T></Animated.View>
      </View>
    </Animated.View>
  );
}
