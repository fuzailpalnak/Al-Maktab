import { useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStored } from "../src/data/use.tsx";
import { useEnter } from "../src/data/welcome.ts";
import { LESSON, LESSON_NOTES, LESSON_WORD } from "../src/study/lesson.ts";
import { quoteOf, wordsOf, type Range } from "../src/study/model.ts";
import { FingerHint } from "../src/ui/finger-hint.tsx";
import { NoteLine } from "../src/ui/note-line.tsx";
import { Button, IconButton, Rise, Star, T } from "../src/ui/parts.tsx";
import { Screen } from "../src/ui/screen.tsx";
import { color, script } from "../src/ui/theme.ts";
import { UnitText, type Look } from "../src/ui/unit-text.tsx";

const WORDS = wordsOf(LESSON), HIDDEN = { ur: false, en: false };
const STEPS = [
  { title: "Tap a word", ask: "Try it on this hadith.", done: "That’s it. Write, and the note stays on that word." },
  { title: "Slide across a few", ask: "Press on a word and slide sideways.", done: "One note can cover the whole phrase." },
  { title: "Your notes come back", ask: "Open the same text in another course and every note on it is there, with who taught it.", done: "" },
];

/** The two things a finger can do in a book, tried out on a hadith, and what comes of it. */
export default function Learn() {
  const router = useRouter(), insets = useSafeAreaInsets(), enter = useEnter();
  const books = useStored((s) => s.shelf(), []);
  const [step, setStep] = useState(0), [lit, setLit] = useState<Range | null>(null);
  const last = step === 2, tried = step === 0 ? !!lit : !!lit && lit.to > lit.from, { title, ask, done } = STEPS[step]!;
  const go = (to: number) => { setLit(null); setStep(to); };
  // the same functions each time: a new one would end the slide it is called from
  const tap = useCallback((w: number) => { if (!last) setLit({ from: w, to: w }); }, [last]);
  const slide = useCallback((r: Range) => setLit(r), []);
  const look: Look = { noted: WORDS.map((_, i) => last && i === LESSON_WORD), whole: false, lit: last ? { from: LESSON_WORD, to: LESSON_WORD } : lit, studying: last };
  return (
    <Screen wash="plain">
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 8 }}>
        <IconButton icon="back" label="Back" onPress={() => { if (step) go(step - 1); else if (router.canGoBack()) router.back(); else router.replace("/"); }} />
        <View accessible accessibilityLabel={`Step ${step + 1} of 3`} style={{ flex: 1, flexDirection: "row", justifyContent: "center", gap: 12 }}>{STEPS.map((s, i) => <Star key={s.title} size={16} fill={i <= step ? color.accent : color.unlit} />)}</View>
        <Button look="bare" style={{ minWidth: 44 }} onPress={() => void enter(false)}>Skip</Button>
      </View>
      <ScrollView contentContainerStyle={{ paddingTop: 32, paddingBottom: 24 }}>
        <Animated.View key={step} entering={FadeIn.duration(300)} style={{ paddingHorizontal: 24, minHeight: 120 }} accessibilityLiveRegion="polite">
          <T as="hero" accessibilityRole="header">{title}</T>
          <T tone={color.soft} style={{ paddingTop: 8 }}>{tried && done ? done : ask}</T>
        </Animated.View>
        <View style={{ marginTop: 16, marginHorizontal: 20, paddingHorizontal: 16, paddingVertical: 24, borderRadius: 24, backgroundColor: color.card, boxShadow: "0 12px 40px rgba(90,40,24,0.1)" }}>
          <UnitText unit={LESSON} look={look} shown={HIDDEN} onTap={tap} {...(step === 1 && { onSlide: slide })} />
          {!last && !lit && <FingerHint slides={step === 1} />}
        </View>
        {!last && lit && <Rise style={{ marginTop: 16, marginHorizontal: 20, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20, borderRadius: 24, backgroundColor: color.card, boxShadow: "0 12px 40px rgba(90,40,24,0.1)" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><T as="smallStrong" tone={color.accent}>{lit.from === lit.to ? "Word" : "Phrase"}</T><Text numberOfLines={1} style={[script("ar", 19), { color: color.ink, flexShrink: 1 }]}>{quoteOf(WORDS, lit)}</Text></View>
          <View style={{ height: 72, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: color.sunk }}><T tone={color.soft}>What did you learn about this?</T></View>
        </Rise>}
        {last && <View style={{ paddingHorizontal: 24, paddingTop: 20, gap: 16 }}>{LESSON_NOTES.map((n, i) => <Rise key={n.who} after={200 + i * 250}><NoteLine {...n} /></Rise>)}</View>}
      </ScrollView>
      <View style={{ paddingHorizontal: 24, paddingBottom: Math.max(insets.bottom, 24) }}>
        {last ? <Button look="main" big onPress={() => void enter(true)}>{books?.length ? "Back to my books" : "Choose my first book"}</Button>
          : <Button look={tried ? "main" : "quiet"} big onPress={() => go(step + 1)}>Next</Button>}
      </View>
    </Screen>
  );
}
