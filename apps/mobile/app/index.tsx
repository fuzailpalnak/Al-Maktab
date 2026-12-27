import { useRouter } from "expo-router";
import { FlatList, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStored } from "../src/data/use.tsx";
import { count, plainTitle } from "../src/study/names.ts";
import { Button, Cover, IconButton, T } from "../src/ui/parts.tsx";
import { Screen } from "../src/ui/screen.tsx";
import { color } from "../src/ui/theme.ts";

/** The books someone is studying, and one way to more. */
export default function Shelf() {
  const router = useRouter(), insets = useSafeAreaInsets();
  const books = useStored((s) => s.shelf(), []);
  return (
    <Screen>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 16 }}>
        <T as="hero" style={{ flex: 1 }} accessibilityRole="header">My books</T>
        {!!books?.some((b) => b.notes) && <IconButton icon="search" label="Search all my notes" onPress={() => router.push("/search")} />}
        <IconButton icon="person" label="Account and backup" onPress={() => router.push("/account")} />
      </View>
      <FlatList data={books ?? []} numColumns={2} keyExtractor={(b) => String(b.id)}
        columnWrapperStyle={{ gap: 20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 24, paddingBottom: 24, flexGrow: 1 }}
        ListEmptyComponent={books && <View style={{ flex: 1, justifyContent: "center", padding: 12, gap: 8 }}>
          <T as="title" style={{ textAlign: "center" }}>Which book are you studying?</T>
          <T tone={color.soft} style={{ textAlign: "center" }}>Get it from the library. It stays on your phone, so you can take notes without internet.</T>
        </View>}
        renderItem={({ item: b }) => (
          <Pressable accessibilityRole="button" onPress={() => router.push(`/book/${b.id}`)} style={{ flex: 1, maxWidth: "47%" }}>
            <Cover id={b.id} title={b.title} name={b.name} height={216} />
            <T as="strong" style={{ paddingTop: 14 }} numberOfLines={2}>{plainTitle(b.title, b.name)}</T>
            <T as="small" tone={color.soft} style={{ paddingTop: 2 }}>{b.notes ? `${count(b.notes, "note")}, ${count(b.professors, "professor")}` : "No notes yet"}</T>
          </Pressable>
        )} />
      <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: Math.max(insets.bottom, 20) }}>
        <Button look="main" big icon="plus" onPress={() => router.push("/library")}>Get books from the library</Button>
      </View>
    </Screen>
  );
}
