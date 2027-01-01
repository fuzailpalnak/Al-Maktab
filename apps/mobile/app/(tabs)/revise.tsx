import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState, Pressable, ScrollView } from "react-native";
import type { BookToday, Today } from "../../src/data/store.ts";
import { useStored } from "../../src/data/use.tsx";
import { count, inDays, onDay, plainTitle } from "../../src/study/names.ts";
import { dayOf } from "../../src/study/schedule.ts";
import { Loading } from "../../src/ui/loading.tsx";
import { Button, Icon, PointStar, Rise, rowStyle, Spine, T } from "../../src/ui/parts.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { color } from "../../src/ui/theme.ts";

/** Today, as a number of days. It goes on when the app is opened again the next morning. */
function useToday(): number {
  const [today, setToday] = useState(() => dayOf(Date.now())), look = useCallback(() => setToday(dayOf(Date.now())), []);
  useFocusEffect(look);
  useEffect(() => { const state = AppState.addEventListener("change", (s) => { if (s === "active") look(); }); return () => state.remove(); }, [look]);
  return today;
}
const titleOf = ({ done, texts }: Today) => (!texts ? (done ? "Done for today" : "Nothing for today") : done ? `${texts} left for today` : `${count(texts, "text")} for today`);
const nextOf = ({ next }: Today, today: number) => (next ? `Next: ${count(next.texts, "text")} ${onDay(next.day, today)}.` : "");
const bookLine = (b: BookToday, today: number) => (b.texts ? `${b.texts} today` : b.fresh ? `${b.fresh} new` : b.next === null ? "" : b.next - today < 7 ? onDay(b.next, today).replace(/^on /, "").replace(/^./, (c) => c.toUpperCase()) : inDays(b.next - today));

/** What is due today, from everything ever noted or from one book. */
export default function ReviseTab() {
  const router = useRouter(), today = useToday();
  const found = useStored(async (s) => ({ now: await s.toRevise(), books: await s.shelf() }), [today]);
  const now = found?.now, books = found?.books.filter((b) => now?.books.has(b.id)) ?? [];
  return (
    <Screen wash="pattern">
      <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 72 }}>
        <T as="hero" accessibilityRole="header">Revise</T>
        {!found && <Loading />}
        {found && <>
          <Rise style={{ alignItems: "center", paddingTop: 24 }}><PointStar size={184} lit={now ? Math.floor((now.done / (now.done + now.texts || 1)) * 8) : 0} /></Rise>
          <T as="title" style={{ textAlign: "center", paddingTop: 24 }}>{now ? titleOf(now) : "Nothing to revise yet"}</T>
          <T tone={color.soft} style={{ textAlign: "center", paddingTop: 4 }}>{!now ? "Texts you take notes on will be waiting here." : now.texts ? "Each text comes back just before you would forget it." : nextOf(now, today)}</T>
          {now && <Button look={now.texts ? "main" : "quiet"} big style={{ marginTop: 24, marginBottom: 16 }} onPress={() => router.push("/revise/all")}>{!now.texts ? "Revise more" : now.done ? "Go on" : "Start revising"}</Button>}
          {books.length > 1 && <T as="smallStrong" tone={color.soft} style={{ paddingTop: 16 }}>Or one book</T>}
          {books.length > 1 && books.map((b) => {
            const own = now!.books.get(b.id)!;
            return (
              <Pressable key={b.id} accessibilityRole="button" onPress={() => router.push(`/revise/${b.id}`)} style={{ ...rowStyle, gap: 12, minHeight: 64 }}>
                <Spine id={b.id} small /><T as="strong" name style={{ flex: 1 }} numberOfLines={1}>{plainTitle(b.title, b.name)}</T>
                <T as={own.texts ? "smallStrong" : "small"} {...(!own.texts && { tone: color.soft })}>{bookLine(own, today)}</T><Icon name="next" size={18} />
              </Pressable>
            );
          })}
        </>}
      </ScrollView>
    </Screen>
  );
}
