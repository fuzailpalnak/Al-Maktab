import { useRouter } from "expo-router";
import { Pressable, ScrollView } from "react-native";
import { ROUND } from "../../src/data/store.ts";
import { useStored } from "../../src/data/use.tsx";
import { count, plainTitle } from "../../src/study/names.ts";
import { Loading } from "../../src/ui/loading.tsx";
import { Button, Icon, PointStar, Rise, rowStyle, Spine, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color } from "../../src/ui/theme.ts";

/** A round from everything ever noted, or from one book. */
export default function ReviseTab() {
  const router = useRouter();
  const found = useStored(async (s) => ({ texts: await s.toRevise(), books: await s.shelf() }), []);
  const all = found?.texts.all ?? 0, books = found?.books.filter((b) => found.texts.books.has(b.id)) ?? [];
  return (
    <Screen wash="pattern">
      <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 72 }}>
        <T as="hero" accessibilityRole="header">Revise</T>
        {!found && <Loading />}
        {found && <>
          <Rise style={{ alignItems: "center", paddingTop: 24 }}><PointStar size={184} lit={0} /></Rise>
          <T as="title" style={{ textAlign: "center", paddingTop: 24 }}>{all ? `${count(Math.min(all, ROUND), "text")} to revise` : "Nothing to revise yet"}</T>
          <T tone={color.soft} style={{ textAlign: "center", paddingTop: 4 }}>{all ? "Remember first, then check your notes. Each text you know lights up the star." : "Texts you take notes on will be waiting here."}</T>
          {all > 0 && <Button look="main" big style={{ marginTop: 24, marginBottom: 16 }} onPress={() => router.push("/revise/all")}>Start revising</Button>}
          {books.length > 1 && <T as="smallStrong" tone={color.soft} style={{ paddingTop: 16 }}>Or one book</T>}
          {books.length > 1 && books.map((b) => (
            <Pressable key={b.id} accessibilityRole="button" onPress={() => router.push(`/revise/${b.id}`)} style={{ ...rowStyle, gap: 12, minHeight: 64 }}>
              <Spine id={b.id} small /><T as="strong" name style={{ flex: 1 }} numberOfLines={1}>{plainTitle(b.title, b.name)}</T>
              <T as="small" tone={color.soft}>{count(found.texts.books.get(b.id)!, "text")}</T><Icon name="next" size={18} />
            </Pressable>
          ))}
        </>}
      </ScrollView>
    </Screen>
  );
}
