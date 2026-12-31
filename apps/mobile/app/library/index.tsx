import type { Book } from "@almaktab/contracts";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStored } from "../../src/data/use.tsx";
import { count } from "../../src/study/names.ts";
import { LIBRARIES, type From } from "../../src/ui/libraries.ts";
import { Header, Pattern, Surface, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color, script } from "../../src/ui/theme.ts";

/** Getting a book begins with where it comes from. */
export default function ChooseLibrary() {
  const insets = useSafeAreaInsets(), known = useStored(async (s) => (await s.recall<Book[]>("library"))?.length ?? 0, []);
  return (
    <Screen wash="plain">
      <Header />
      <ScrollView contentContainerStyle={{ flexGrow: 1, gap: 16, paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16) + 16 }}>
        <T as="hero" accessibilityRole="header" style={{ paddingHorizontal: 4, paddingTop: 8, paddingBottom: 8 }}>Choose a library</T>
        <Door from="abu-zaid" about={known ? `${count(known, "book")}, in Urdu and Roman` : "In Urdu and Roman"} />
        <Door from="shamela" about="Thousands of books, in Arabic" />
      </ScrollView>
    </Screen>
  );
}

function Door({ from, about }: { from: From; about: string }) {
  const router = useRouter(), { arabic, english, tones } = LIBRARIES[from];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${english}. ${about}`} onPress={() => router.push(`/library/${from}`)}
      style={({ pressed }) => ({ flexGrow: 1, minHeight: 176, borderRadius: 28, boxShadow: "0 16px 32px rgba(60,30,20,0.2)", opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
      <View style={{ flex: 1, borderRadius: 28, overflow: "hidden", alignItems: "center", justifyContent: "center", paddingVertical: 16, paddingHorizontal: 24 }}>
        <Surface tones={tones} glow /><Pattern opacity={0.28} size={[350, 300]} tile={56} />
        <Text style={[script("ar", 42), { lineHeight: 80, color: color.onAccent, textAlign: "center" }]}>{arabic}</Text>
        <T as="strong" tone={color.onAccent} style={{ textAlign: "center" }}>{english}</T>
        <T as="small" tone={color.onAccent} style={{ textAlign: "center", paddingTop: 8 }}>{about}</T>
      </View>
    </Pressable>
  );
}
