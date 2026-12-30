import { Redirect, useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { Easing, FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { G, Path, Rect } from "react-native-svg";
import { useSync } from "../src/data/backup.tsx";
import { useSignIn } from "../src/data/sign-in.ts";
import { GoogleButton } from "../src/ui/google-button.tsx";
import { Button, Icon, Rise, Rubric, STAR, T, type IconName } from "../src/ui/parts.tsx";
import { LightBar, Screen } from "../src/ui/screen.tsx";
import { Mark, useSplashGone } from "../src/ui/splash.tsx";
import { color } from "../src/ui/theme.ts";

/** How long "Your notes are safe" stands before the app goes on by itself. */
const SAFE = 2800;

/**
 * The first screen of a new phone, once. It begins as the splash ends, star and name in the same place, so that the splash
 * seems to turn into it. Afterwards it says where the notes are kept: for people without a place that is something to know.
 */
export default function SignIn() {
  const router = useRouter(), { sync, opened, owner } = useSync();
  const [then, setThen] = useState<"safe" | "local">();
  const enter = () => { if (router.canDismiss()) router.dismissAll(); router.replace("/"); };
  const { working, problem, press } = useSignIn(() => {
    if (!sync.state.session?.cloud) setThen("local");
    else if (sync.state.error) enter(); // signed in, but nothing is backed up yet: do not say so
    else setThen("safe");
  });
  useEffect(() => {
    if (then !== "safe") return;
    const timer = setTimeout(enter, SAFE);
    return () => clearTimeout(timer);
  }, [then]);
  if (then === "local") return <OnlyHere onDone={enter} />;
  if (opened && owner && !working && !then) return <Redirect href="/" />;
  return <Red safe={then === "safe"} working={working} problem={problem} onPress={press} onSkip={() => void sync.skip()} />;
}

function Red({ safe, working, problem, onPress, onSkip }: { safe: boolean; working: boolean; problem: string; onPress: () => void; onSkip: () => void }) {
  const { height } = useWindowDimensions(), insets = useSafeAreaInsets(), gone = useSplashGone();
  const small = height < 700, up = safe ? 96 : small ? 168 : 136, lift = useSharedValue(0);
  useEffect(() => { if (gone) lift.set(withTiming(-up, { duration: 600, easing: Easing.bezier(0.5, 0, 0.2, 1) })); }, [gone, up, lift]);
  const lifted = useAnimatedStyle(() => ({ transform: [{ translateY: lift.get() }] }));
  return (
    <View style={{ flex: 1, backgroundColor: color.accent }}>
      <LightBar /><Rubric />
      <Animated.View style={[{ position: "absolute", top: "50%", marginTop: -66, left: 24, right: 24, alignItems: "center" }, lifted]}>
        <Mark>{safe && <Animated.View entering={FadeIn.duration(300)}><Icon name="check" size={40} tone={color.onAccent} /></Animated.View>}</Mark>
        {safe ? <Animated.View key="safe" entering={FadeInDown.duration(400)} accessibilityLiveRegion="polite" style={{ alignItems: "center", paddingTop: 28, maxWidth: 320 }}>
          <T as="hero" tone={color.onAccent} accessibilityRole="header" style={{ textAlign: "center" }}>Your notes are safe</T>
          <T tone={color.onAccent} style={{ textAlign: "center", paddingTop: 12 }}>They are backed up as you write, and are there when you sign in on another phone.</T>
        </Animated.View> : <View style={{ alignItems: "center", paddingTop: 28 }}>
          <T as="hero" tone={color.onAccent} accessibilityRole="header">Al-Maktab</T>
          <T tone={color.onAccent} style={{ paddingTop: 4 }}>Your notes, kept with the text</T>
        </View>}
      </Animated.View>
      {gone && !safe && <Rise after={250} style={{ position: "absolute", bottom: Math.max(insets.bottom, 16) + 24, left: 24, right: 24, alignItems: "center" }}>
        <View style={{ width: "100%", maxWidth: 420, alignItems: "center" }}>
          {!!problem && <View accessibilityLiveRegion="polite" style={{ width: "100%", marginBottom: 20, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 16, backgroundColor: "rgba(60,8,4,0.42)" }}>
            <T tone={color.onAccent} style={{ textAlign: "center" }}>{problem}</T>
          </View>}
          {!(problem && small) && <T tone={color.onAccent} style={{ textAlign: "center", maxWidth: 330, paddingBottom: 24 }}>You sign in once. After that your books and notes open without internet too.</T>}
          <GoogleButton onPress={onPress} busy={working} />
          <T as="small" tone={color.onAccent} style={{ textAlign: "center", paddingTop: 16 }}>We see only your name and email address.</T>
          {__DEV__ && <Button look="bare" tone={color.onAccent} style={{ marginBottom: -20 }} onPress={onSkip}>Go on without signing in (testing only)</Button>}
        </View>
      </Rise>}
    </View>
  );
}

/** For everyone who has no place in the cloud: what they have, where it is kept, and what will come. In calm words, but never as if there were a backup. Shown once. */
function OnlyHere({ onDone }: { onDone: () => void }) {
  const insets = useSafeAreaInsets(), small = useWindowDimensions().height < 700; // what they must know stands higher then
  return (
    <Screen wash="pattern">
      <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 24, paddingBottom: 16 }}>
        <Rise style={{ alignItems: "center", paddingBottom: small ? 16 : 24 }}><Phone size={small ? 0.45 : 1} /></Rise>
        <Rise after={80}>
          <T as="hero" accessibilityRole="header">Everything is ready for you</T>
          <T tone={color.soft} style={{ paddingTop: 12, paddingBottom: 20 }}>Read, take notes and revise as much as you like, with or without internet.</T>
        </Rise>
        <Rise after={160}><Fact icon="phone" title="Your notes are saved on this phone">They are here every time you open the app. Keep it installed, as this is where your notes live.</Fact></Rise>
        <Rise after={240}><Fact icon="cloud" title="Online backup is on its way">It will be an optional plan that also brings your notes to a new phone. We will tell you here when it opens.</Fact></Rise>
      </ScrollView>
      <View style={{ paddingHorizontal: 24, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 16) + 8 }}><Button look="main" big onPress={onDone}>Start with my first book</Button></View>
    </Screen>
  );
}
function Fact({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", gap: 16, paddingVertical: 16, borderTopWidth: 1, borderTopColor: color.line }}>
      <Icon name={icon} size={24} tone={color.accent} />
      <View style={{ flex: 1, gap: 4 }}><T as="strong">{title}</T><T tone={color.soft}>{children}</T></View>
    </View>
  );
}
const Phone = ({ size }: { size: number }) => (
  <Svg width={132 * size} height={184 * size} viewBox="0 0 132 184">
    <Rect x={6} y={6} width={120} height={172} rx={22} fill={color.card} stroke={color.ink} strokeWidth={2.5} />
    <Path d="M54 18h24" stroke={color.ink} strokeWidth={2.5} strokeLinecap="round" />
    <G transform="translate(34 40) scale(0.64)"><Path d={STAR} fill={color.accent} /></G>
    <Path d="M54 73l8 8 16-17" stroke={color.onAccent} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    <Path d="M34 126h64M34 140h64M34 154h38" stroke={color.unlit} strokeWidth={5} strokeLinecap="round" />
  </Svg>
);
