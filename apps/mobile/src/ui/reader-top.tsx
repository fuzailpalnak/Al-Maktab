import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";
import Animated, { FadeIn, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { Button, Icon, IconButton, T } from "./parts.tsx";
import { SIZES, useColor, type Page } from "./theme.ts";

export type Open = "page" | null;
interface Props {
  title: string; about: string; read: SharedValue<number>;
  open: Open; onOpen: (open: Open) => void; onContents?: () => void;
  /** Changes under whom. Not given while studying */ onWho?: () => void;
  page: Page; onPage: (page: Page) => void;
}

/** The top of the reader. The settings open inside it and push the text down: nothing lies over it. */
export function ReaderTop({ title, about, read, open, onOpen, onContents, onWho, page, onPage }: Props) {
  const color = useColor(), router = useRouter(), setting = open === "page";
  const far = useAnimatedStyle(() => ({ width: `${2 + 98 * read.get()}%` }));
  const at = SIZES.indexOf(page.size), resize = (by: number) => onPage({ ...page, size: SIZES[at + by] ?? page.size });
  const line = { flexDirection: "row", alignItems: "center", gap: 8 } as const;
  return (
    <View style={{ borderBottomWidth: 2, borderBottomColor: color.line }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 4 }}>
        <IconButton icon="back" label="Back" fill="transparent" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
        <Pressable accessibilityRole="button" disabled={!onWho} accessibilityLabel={onWho ? `${title}. ${about}. Change or add a teacher` : `${title}. ${about}`} onPress={onWho} style={{ flex: 1, minHeight: 56, justifyContent: "center", paddingHorizontal: 4 }}>
          <T as="title" name style={{ fontSize: 24, lineHeight: 28 }} numberOfLines={1}>{title}</T>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <T as="small" tone={color.soft} numberOfLines={1} style={{ flexShrink: 1 }}>{about}</T>{onWho && <Icon name="down" size={14} />}
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Text size and translations" accessibilityState={{ expanded: setting }} onPress={() => onOpen(setting ? null : "page")}
          style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: setting ? color.accentTint : "transparent" }}>
          <T as="strong" style={{ fontSize: 18 }} tone={setting || page.ur || page.en ? color.accent : color.soft}>Aa</T>
        </Pressable>
        {onContents && <IconButton icon="list" label="Contents" fill="transparent" tone={color.soft} onPress={onContents} />}
      </View>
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
