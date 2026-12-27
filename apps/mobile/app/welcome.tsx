import { useRouter } from "expo-router";
import { Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LESSON, LESSON_NOTES, LESSON_WORD } from "../src/study/lesson.ts";
import { wordsOf } from "../src/study/model.ts";
import { NoteLine } from "../src/ui/note-line.tsx";
import { Button, Rise, Rubric, T } from "../src/ui/parts.tsx";
import { LightBar, Screen } from "../src/ui/screen.tsx";
import { color, script } from "../src/ui/theme.ts";

/** The very first screen, once: what the app is for, shown rather than told. */
export default function Welcome() {
  const router = useRouter(), insets = useSafeAreaInsets(), { height } = useWindowDimensions();
  const words = wordsOf(LESSON), note = LESSON_NOTES[1]!;
  return (
    <Screen top={false}>
      <LightBar />
      <View style={{ flex: 1, minHeight: 0, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: "hidden", justifyContent: "center", paddingTop: insets.top, paddingHorizontal: 24 }}>
        <Rubric />
        <Rise after={250} style={{ padding: 20, borderRadius: 24, backgroundColor: color.paper, boxShadow: "0 24px 48px rgba(70,10,6,0.36)" }}>
          <Text style={[script("ar", 26), { color: color.ink }]}>
            {words.slice(0, LESSON_WORD).join(" ")} <Text style={{ color: color.accent, backgroundColor: color.marked }}>{words[LESSON_WORD]}</Text> {words.slice(LESSON_WORD + 1).join(" ")}
          </Text>
        </Rise>
        {height > 640 && <Rise after={550} style={{ marginTop: 16, marginLeft: 32, padding: 16, borderRadius: 20, backgroundColor: color.card, boxShadow: "0 16px 40px rgba(70,10,6,0.36)" }}><NoteLine {...note} /></Rise>}
      </View>
      <View style={{ paddingHorizontal: 24, paddingTop: 32, paddingBottom: Math.max(insets.bottom, 16) }}>
        <Rise after={300}><T as="hero" accessibilityRole="header">Every lesson, beside the words it explains</T></Rise>
        <Rise after={380}><T tone={color.soft} style={{ paddingTop: 12, paddingBottom: 32 }}>Tap a word in your book and write what you learned. It is there whenever you open that text again.</T></Rise>
        <Button look="main" big onPress={() => router.push("/learn")}>Get started</Button>
        <Button look="bare" style={{ marginTop: 8 }} onPress={() => router.push("/account?in=1")}>I already have an account</Button>
      </View>
    </Screen>
  );
}
