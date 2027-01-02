import { useRouter } from "expo-router";
import { Keyboard, Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { Icon, IconButton, T } from "./parts.tsx";
import { useColor, type Page } from "./theme.ts";

export type Open = "page" | "marks" | null;
interface Props {
  title: string; about: string; read: SharedValue<number>;
  open: Open; onOpen: (open: Open) => void; onContents?: () => void;
  /** Whether a bookmark is in sight. Not given while studying */ marked?: boolean;
  /** Changes under whom. Not given while studying */ onWho?: () => void;
  page: Page;
}

/** The top of the reader. The settings open inside it and push the text down: nothing lies over it. */
export function ReaderTop({ title, about, read, open, onOpen, onContents, onWho, marked, page }: Props) {
  const color = useColor(), router = useRouter(), setting = open === "page";
  const far = useAnimatedStyle(() => ({ width: `${2 + 98 * read.get()}%` }));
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
        <Pressable accessibilityRole="button" accessibilityLabel="Text size and translations" accessibilityState={{ expanded: setting }} onPress={() => { Keyboard.dismiss(); onOpen(setting ? null : "page"); }}
          style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: setting ? color.accentTint : "transparent" }}>
          <T as="strong" style={{ fontSize: 18 }} tone={setting || page.ur || page.en ? color.accent : color.soft}>Aa</T>
        </Pressable>
        {marked !== undefined && <IconButton icon="bookmark" solid={marked} label={marked ? "Bookmarks. One is on this page" : "Bookmarks"} fill={open === "marks" ? color.accentTint : "transparent"} tone={marked || open === "marks" ? color.accent : color.soft} onPress={() => { Keyboard.dismiss(); onOpen(open === "marks" ? null : "marks"); }} />}
        {onContents && <IconButton icon="list" label="Contents" fill="transparent" tone={color.soft} onPress={onContents} />}
      </View>
      <Animated.View style={[{ position: "absolute", left: 0, bottom: -2, height: 2, backgroundColor: color.accent }, far]} />
    </View>
  );
}
