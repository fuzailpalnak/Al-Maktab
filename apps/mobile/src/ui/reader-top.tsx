import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";
import Animated, { FadeIn, useAnimatedStyle, useDerivedValue, withTiming, type SharedValue } from "react-native-reanimated";
import type { NotebookRow } from "../data/store.ts";
import { count, initial, month } from "../study/names.ts";
import { AskProfessor } from "./ask-professor.tsx";
import { Button, Icon, IconButton, rowStyle, Star, T } from "./parts.tsx";
import { SIZES, useColor, type Page } from "./theme.ts";

export type Open = "who" | "page" | null;
interface Lessons { notebooks: NotebookRow[]; /** The one being written in */ current: string | null; onNotebook: (id: string) => void; onProfessor: (name: string) => void }
interface Props {
  title: string; about: string; read: SharedValue<number>;
  open: Open; onOpen: (open: Open) => void; onContents?: () => void;
  /** Whose lessons there are, to choose from. Not given while studying */ lessons?: Lessons;
  page: Page; onPage: (page: Page) => void;
}

/** The top of the reader. The professors and the settings open inside it and push the text down: nothing lies over it. */
export function ReaderTop({ title, about, read, open, onOpen, onContents, lessons, page, onPage }: Props) {
  const color = useColor(), router = useRouter(), who = open === "who", setting = open === "page";
  const turn = useDerivedValue(() => withTiming(who ? 180 : 0, { duration: 220 }), [who]);
  const turned = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));
  const far = useAnimatedStyle(() => ({ width: `${2 + 98 * read.get()}%` }));
  const at = SIZES.indexOf(page.size), resize = (by: number) => onPage({ ...page, size: SIZES[at + by] ?? page.size });
  const line = { flexDirection: "row", alignItems: "center", gap: 8 } as const;
  return (
    <View style={{ borderBottomWidth: 2, borderBottomColor: color.line }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 4 }}>
        <IconButton icon="back" label="Back" fill="transparent" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
        <Pressable accessibilityRole="button" disabled={!lessons} accessibilityState={{ expanded: who }} accessibilityLabel={lessons ? `${title}. ${about}. Change professor` : `${title}. ${about}`} onPress={() => onOpen(who ? null : "who")} style={{ flex: 1, minHeight: 56, justifyContent: "center", paddingHorizontal: 4 }}>
          <T as="title" style={{ fontSize: 24, lineHeight: 28 }} numberOfLines={1}>{title}</T>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <T as="small" tone={color.soft} numberOfLines={1} style={{ flexShrink: 1 }}>{about}</T>{lessons && <Animated.View style={turned}><Icon name="down" size={14} /></Animated.View>}
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Text size and translations" accessibilityState={{ expanded: setting }} onPress={() => onOpen(setting ? null : "page")}
          style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: setting ? color.accentTint : "transparent" }}>
          <T as="strong" style={{ fontSize: 18 }} tone={setting || page.ur || page.en ? color.accent : color.soft}>Aa</T>
        </Pressable>
        {onContents && <IconButton icon="list" label="Contents" fill="transparent" tone={color.soft} onPress={onContents} />}
      </View>
      {who && lessons && <Animated.View entering={FadeIn.duration(220)} style={{ paddingHorizontal: 20, paddingBottom: 20 }}>
        <T as="smallStrong" tone={color.soft} style={{ paddingVertical: 8 }}>{lessons.notebooks.length ? "Take notes with" : "Who is teaching you this book?"}</T>
        {lessons.notebooks.map((n) => (
          <Pressable key={n.id} accessibilityRole="button" accessibilityState={{ selected: n.id === lessons.current }} onPress={() => lessons.onNotebook(n.id)} style={{ ...rowStyle, borderBottomColor: color.line, gap: 12, minHeight: 64 }}>
            <Star size={38}>{initial(n.professor)}</Star>
            <View style={{ flex: 1 }}><T as="strong" tone={n.id === lessons.current ? color.accent : color.ink}>{n.professor}</T><T as="small" tone={color.soft}>{month(n.startedAt)}, {n.notes ? count(n.notes, "note") : "no notes yet"}</T></View>
            {n.id === lessons.current && <Icon name="check" size={18} tone={color.accent} />}
          </Pressable>
        ))}
        <View style={{ paddingTop: lessons.notebooks.length ? 16 : 4 }}><AskProfessor without={lessons.notebooks.map((n) => n.professor)} onChoose={lessons.onProfessor} /></View>
      </Animated.View>}
      {setting && <Animated.View entering={FadeIn.duration(220)} style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20, gap: 12 }}>
        <View style={line}>
          <T style={{ flex: 1 }}>Text size</T>
          {([[-1, "Smaller text", 14], [1, "Larger text", 22]] as const).map(([by, label, size]) => {
            const none = !SIZES[at + by];
            return (
              <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: none }} disabled={none} onPress={() => resize(by)} style={({ pressed }) => ({ width: 64, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: color.button, opacity: none ? 0.4 : pressed ? 0.7 : 1 })}>
                <T as="strong" style={{ fontSize: size, lineHeight: 26 }}>A</T>
              </Pressable>
            );
          })}
        </View>
        <View style={line}>
          <T style={{ flex: 1 }}>Under the Arabic</T>
          <Button look={page.ur ? "on" : "quiet"} onPress={() => onPage({ ...page, ur: !page.ur })}>Urdu</Button>
          <Button look={page.en ? "on" : "quiet"} onPress={() => onPage({ ...page, en: !page.en })}>Roman</Button>
        </View>
        <View style={line}>
          <T style={{ flex: 1 }}>Page</T>
          <Button look={page.night ? "quiet" : "on"} onPress={() => onPage({ ...page, night: false })}>Day</Button>
          <Button look={page.night ? "on" : "quiet"} onPress={() => onPage({ ...page, night: true })}>Night</Button>
        </View>
      </Animated.View>}
      <Animated.View style={[{ position: "absolute", left: 0, bottom: -2, height: 2, backgroundColor: color.accent }, far]} />
    </View>
  );
}
