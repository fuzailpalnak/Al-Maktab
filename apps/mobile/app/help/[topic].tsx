import { Redirect, useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { Linking, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HELP } from "../../src/study/help.ts";
import { Button, Fold, Header, Icon, Star, Surface, T, type IconName } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color, covers, script } from "../../src/ui/theme.ts";

/** One topic of the help: a picture of what to look for, then short answers. */
export default function HelpTopic() {
  const { topic } = useLocalSearchParams<{ topic: string }>(), insets = useSafeAreaInsets(), found = HELP.find((h) => h.id === topic);
  if (!found) return <Redirect href="/help" />;
  return (
    <Screen wash="pattern">
      <Header />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: Math.max(insets.bottom, 16) + 24 }}>
        <T as="hero" accessibilityRole="header">{found.title}</T>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ alignItems: "center", justifyContent: "center", minHeight: 136, marginTop: 20, marginBottom: 8, padding: 20, borderRadius: 24, backgroundColor: color.sunk, pointerEvents: "none" }}>{PICTURES[found.id]}</View>
        {found.items.map((q) => (
          <View key={q.on} style={{ gap: 4, paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: color.line }}>
            <T as="strong" accessibilityRole="header">{q.on}</T><T tone={color.soft}>{q.text}</T>
            {!!q.link && <Button look="bare" tone={color.accent} style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} onPress={() => void Linking.openURL(q.link!)}>Open tanzil.net</Button>}
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

const round = { height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: color.card } as const;
const Pill = ({ children, main }: { children: string; main?: boolean }) => <View style={{ ...round, paddingHorizontal: 20, ...(main && { backgroundColor: color.accent }) }}><T as="strong" tone={main ? color.onAccent : color.ink}>{children}</T></View>;
const Door = ({ icon, dark }: { icon: IconName; dark?: boolean }) => <View style={{ width: 52, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: dark ? "rgba(0,0,0,0.3)" : color.card }}><Icon name={icon} tone={dark ? "#FFFFFF" : color.ink} /></View>;
const Teacher = ({ name, letter, tone }: { name: string; letter: string; tone: string }) => <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><Star size={38} fill={tone}>{letter}</Star><T as="strong">{name}</T></View>;

const PICTURES: Record<string, ReactNode> = {
  take: <View style={{ alignSelf: "stretch", gap: 8 }}>
    <View style={{ flexDirection: "row-reverse", justifyContent: "center" }}>
      {["الْمَرْءُ", "مَعَ", "مَنْ", "أَحَبَّ"].map((w, i) => <View key={w} style={{ paddingHorizontal: 5, borderRadius: 8, backgroundColor: i === 3 ? color.marked : "transparent" }}><Text style={[script("ar", 26), { color: i === 3 ? color.accent : color.ink }]}>{w}</Text></View>)}
    </View>
    <View style={{ paddingVertical: 10, paddingHorizontal: 18, borderRadius: 20, backgroundColor: color.card }}><T>Love decides whose company you keep.</T></View>
  </View>,
  teach: <View style={{ gap: 12 }}><Teacher name="Ustadha Maryam" letter="M" tone="#2A5A4D" /><Teacher name="Ustadh Bilal" letter="B" tone="#5B2C54" /></View>,
  study: <View style={{ flexDirection: "row", alignItems: "center", gap: 20 }}><View style={{ ...round, width: 52 }}><Icon name="back" size={22} tone={color.ink} /></View><T as="strong">3 of 7</T><Pill main>Next</Pill></View>,
  find: <View style={{ ...round, height: 56, borderRadius: 28, alignSelf: "stretch", flexDirection: "row", justifyContent: "flex-start", gap: 12, paddingHorizontal: 20 }}><Icon name="search" /><T>friend</T></View>,
  rev: <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10 }}><Pill>Forgot</Pill><Pill>With effort</Pill><Pill main>I knew it</Pill></View>,
  book: <View style={{ flexDirection: "row", gap: 8, paddingVertical: 28, paddingHorizontal: 24, borderTopLeftRadius: 4, borderBottomLeftRadius: 4, borderTopRightRadius: 20, borderBottomRightRadius: 20, overflow: "hidden" }}><Surface tones={covers[3]!} /><Fold /><Door icon="edit" /><Door icon="book" /><Door icon="bin" dark /></View>,
  safe: <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}><Star size={64} fill={color.accent}><Icon name="check" size={28} tone={color.onAccent} /></Star><T as="strong">Backed up</T></View>,
};
