import { useRouter } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HELP } from "../../src/study/help.ts";
import { Button, Header, Icon, rowStyle, Star, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color } from "../../src/ui/theme.ts";

/** All help in one place: what someone wants to do, and the first lesson to try it again. */
export default function Help() {
  const router = useRouter(), insets = useSafeAreaInsets();
  return (
    <Screen wash="pattern">
      <Header />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: Math.max(insets.bottom, 16) + 16 }}>
        <T as="hero" accessibilityRole="header">Help</T>
        <T tone={color.soft} style={{ paddingTop: 4, paddingBottom: 8 }}>What would you like to do?</T>
        {HELP.map((h) => (
          <Pressable key={h.id} accessibilityRole="button" onPress={() => router.push(`/help/${h.id}`)} style={({ pressed }) => ({ ...rowStyle, gap: 14, minHeight: 72, opacity: pressed ? 0.6 : 1 })}>
            <Star size={48} fill={color.accentTint}><Icon name={h.icon} tone={color.accent} /></Star>
            <View style={{ flex: 1 }}><T as="strong">{h.title}</T><T as="small" tone={color.soft}>{h.about}</T></View>
            <Icon name="next" size={18} />
          </Pressable>
        ))}
        <Button look="tint" big style={{ marginTop: 24 }} onPress={() => router.push("/welcome")}>Try it on one hadith</Button>
      </ScrollView>
    </Screen>
  );
}
