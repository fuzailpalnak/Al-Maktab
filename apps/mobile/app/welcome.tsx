import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Text, useWindowDimensions, View, type TextStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStored } from "../src/data/use.tsx";
import { useEnter } from "../src/data/welcome.ts";
import { LESSON, LESSON_NOTE, LESSON_TITLE, LESSON_WORD } from "../src/study/lesson.ts";
import { bare, wordsOf, wordsOfLine } from "../src/study/model.ts";
import { NoteLine } from "../src/ui/note-line.tsx";
import { Button, Rise, Rubric, Rule, T } from "../src/ui/parts.tsx";
import { TeacherStars } from "../src/ui/teachers.tsx";
import { LightBar, Screen } from "../src/ui/screen.tsx";
import { color, script } from "../src/ui/theme.ts";

const TITLE = wordsOfLine(LESSON_TITLE), WORDS = [...wordsOf(LESSON), ...TITLE], TEXT = WORDS.length - TITLE.length;

/** The very first screen: what the app is for, tried out on a hadith. Also opened again from the account page. */
export default function Welcome() {
  const router = useRouter(), insets = useSafeAreaInsets(), enter = useEnter();
  const books = useStored((s) => s.shelf(), []), [tried, setTried] = useState<number | null>(null);
  const small = useWindowDimensions().height < 680;
  const marked = tried ?? LESSON_WORD;
  /** The title comes after the text in WORDS, so that a word has one number. */
  const words = (from: number, to: number, look: TextStyle) => (
    <View style={{ flexDirection: "row-reverse", flexWrap: "wrap" }}>
      {WORDS.slice(from, to).map((w, i) => {
        const at = from + i, on = at === marked;
        return (
          <Pressable key={at} accessibilityRole="button" onPress={() => setTried(at)} style={{ paddingHorizontal: 5, borderRadius: 10, backgroundColor: !on ? "transparent" : tried === null ? color.markedWhole : color.marked }}>
            <Text style={[look, { color: on ? color.accent : color.ink }]}>{w}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  return (
    <Screen top={false}>
      <LightBar />
      <View style={{ flex: 1, minHeight: 0, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: "hidden", justifyContent: "center", paddingTop: insets.top, paddingHorizontal: 24 }}>
        <Rubric />
        <Rise after={250} style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 20, borderRadius: 24, backgroundColor: color.paper, boxShadow: "0 24px 48px rgba(70,10,6,0.36)" }}>
          {words(TEXT, WORDS.length, script("ur", 18, true))}
          <View style={{ paddingTop: 4, paddingBottom: 8 }}><Rule /></View>
          {words(0, TEXT, script("ar", 26))}
        </Rise>
        <View style={{ height: 124, paddingTop: 16 }} accessibilityLiveRegion="polite">
          {tried === null ? <Rise after={550}><T as="strong" tone={color.onAccent} style={{ textAlign: "center", paddingTop: 8 }}>Tap the marked word</T></Rise>
            : <Rise key={tried} style={{ marginLeft: 32, padding: 16, borderRadius: 20, backgroundColor: color.card, boxShadow: "0 16px 40px rgba(70,10,6,0.36)" }}>
              <NoteLine body={tried === LESSON_WORD ? LESSON_NOTE.body : tried >= TEXT ? "Your note on this title, or on its whole section, would be here." : `Your note on ${bare(WORDS[tried]!)} would be here.`}><View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 6 }}><TeacherStars names={[LESSON_NOTE.who]} size={24} /><T as="small" tone={color.soft}>{`Under ${LESSON_NOTE.who}, this week`}</T></View></NoteLine>
            </Rise>}
        </View>
      </View>
      <View style={{ paddingHorizontal: 24, paddingTop: 28, paddingBottom: Math.max(insets.bottom, 16) }}>
        <T as={small ? "title" : "hero"} accessibilityRole="header" style={{ marginBottom: small ? 20 : 12 }}>Every lesson, beside the words it explains</T>
        {!small && <T tone={color.soft} style={{ paddingBottom: 24 }}>Tap a word of a text or a title, or slide across a few, and write what you learned. It is there whenever you open that place again.</T>}
        <Button look="main" big onPress={() => void enter(true)}>{books?.length ? "Back to my books" : "Choose my first book"}</Button>
        {!books?.length && <Button look="bare" style={{ marginTop: 8 }} onPress={() => router.push("/account?in=1")}>I already have an account</Button>}
      </View>
    </Screen>
  );
}
