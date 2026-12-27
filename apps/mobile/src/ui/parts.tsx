import { useRouter } from "expo-router";
import { useMemo, type ReactNode } from "react";
import { Pressable, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import { titleOf } from "../study/names.ts";
import type { Title } from "@almaktab/contracts";
import { color, coverOf, script, type } from "./theme.ts";

export function T({ as = "body", tone, style, ...props }: TextProps & { as?: keyof typeof type; tone?: string }) {
  return <Text {...props} style={[type[as], { color: tone ?? color.ink }, style]} />;
}

/** The eight-pointed star: two squares, one turned. */
const star = (r: number, cx: number, cy: number) => Array.from({ length: 16 }, (_, i) => {
  const at = i % 2 ? r * Math.cos(Math.PI / 4) / Math.cos(Math.PI / 8) : r, a = i * Math.PI / 8;
  return `${i ? "L" : "M"}${(cx + at * Math.cos(a)).toFixed(1)} ${(cy + at * Math.sin(a)).toFixed(1)}`;
}).join("") + "Z";
const STAR = star(50, 50, 50);

export function Star({ size, fill = color.ink, children }: { size: number; fill?: string; children?: ReactNode }) {
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: "absolute" }}><Path d={STAR} fill={fill} /></Svg>
      {typeof children === "string" ? <T as={size > 40 ? "strong" : "smallStrong"} tone={color.onDark}>{children}</T> : children}
    </View>
  );
}

const lattices = new Map<string, string>();
function lattice(w: number, h: number, tile: number): string {
  const key = `${w}x${h}/${tile}`;
  let d = lattices.get(key);
  if (!d) {
    d = "";
    for (let y = 0; y <= h + tile; y += tile) for (let x = 0; x <= w + tile; x += tile) d += star(tile / 2, x, y);
    lattices.set(key, d);
  }
  return d;
}
/** Stars and crosses, ruled lightly behind what stands on it. */
export function Pattern({ opacity, tile = 44 }: { opacity: number; tile?: number }) {
  return (
    <Svg style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} width="100%" height="100%" viewBox="0 0 396 308" preserveAspectRatio="xMidYMid slice" pointerEvents="none">
      <Path d={lattice(396, 308, tile)} stroke="#FFFFFF" strokeOpacity={opacity} fill="none" />
    </Svg>
  );
}

const ICONS = {
  back: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7", up: "M5 15l7-7 7 7", down: "M5 9l7 7 7-7", close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14", check: "M5 12.5l4.5 4.5L19 7.5", edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4", list: "M4 6h16M4 12h16M4 18h10",
  person: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 3.5-6 8-6s8 2 8 6",
};
export function Icon({ name, size = 20, tone = color.soft }: { name: keyof typeof ICONS; size?: number; tone?: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={ICONS[name]} stroke={tone} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>;
}

export function IconButton({ icon, label, onPress, tone = color.ink, fill = color.button, style }: { icon: keyof typeof ICONS; label: string; onPress: () => void; tone?: string; fill?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4}
      style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: fill, opacity: pressed ? 0.6 : 1 }, style]}>
      <Icon name={icon} tone={tone} />
    </Pressable>
  );
}

type Look = "main" | "quiet" | "tint" | "bare" | "dark";
const LOOKS: Record<Look, { fill: string; tone: string }> = {
  main: { fill: color.accent, tone: color.onAccent }, quiet: { fill: color.button, tone: color.ink },
  tint: { fill: color.accentTint, tone: color.accent }, bare: { fill: "transparent", tone: color.soft }, dark: { fill: color.ink, tone: color.onDark },
};
export function Button({ children, onPress, look = "quiet", icon, big, disabled, style }: { children: string; onPress: () => void; look?: Look; icon?: keyof typeof ICONS; big?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const { fill, tone } = disabled ? { fill: color.line, tone: "#5F5952" } : LOOKS[look];
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [{ height: big ? 56 : 44, borderRadius: 28, paddingHorizontal: look === "bare" ? 8 : big ? 24 : 18, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", backgroundColor: fill, opacity: pressed ? 0.7 : 1 }, style]}>
      {icon && <Icon name={icon} size={16} tone={tone} />}
      <T as={big ? "strong" : "smallStrong"} tone={tone} numberOfLines={1}>{children}</T>
    </Pressable>
  );
}

export function Header({ title, sub, right, children }: { title?: string; sub?: string; right?: ReactNode; children?: ReactNode }) {
  const router = useRouter();
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <IconButton icon="back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
        <View style={{ flex: 1 }}>
          {!!title && <T as="title" numberOfLines={1} accessibilityRole="header">{title}</T>}
          {!!sub && <T as="small" tone={color.soft} numberOfLines={1}>{sub}</T>}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

/** A book drawn from its title. */
export function Cover({ id, title, name, height }: { id: number; title: Title; name: string; height: number }) {
  const { script: own, roman } = useMemo(() => titleOf(title, name), [title, name]);
  const text = own?.text ?? roman, size = text.length > 30 ? 15 : text.length > 16 ? 18 : 23;
  return (
    <View style={{ height, backgroundColor: coverOf(id), borderTopLeftRadius: 4, borderBottomLeftRadius: 4, borderTopRightRadius: 16, borderBottomRightRadius: 16, overflow: "hidden", padding: 20, paddingVertical: 32 }}>
      <Pattern opacity={0.22} />
      <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 6, backgroundColor: "rgba(0,0,0,0.16)" }} />
      <View style={{ flex: 1, borderWidth: 1, borderColor: "rgba(255,255,255,0.56)", backgroundColor: coverOf(id), alignItems: "center", justifyContent: "center", padding: 6 }}>
        <Text numberOfLines={4} style={[script(own?.lang ?? "en", size), { color: "#FFFFFF", textAlign: "center" }]}>{text}</Text>
      </View>
    </View>
  );
}
export function Spine({ id }: { id: number }) {
  return (
    <View style={{ width: 44, height: 60, borderRadius: 8, borderTopLeftRadius: 2, borderBottomLeftRadius: 2, backgroundColor: coverOf(id), alignItems: "center", justifyContent: "center" }}>
      <Star size={20} fill="rgba(255,255,255,0.4)" />
    </View>
  );
}

export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ backgroundColor: color.ink, borderRadius: 24, overflow: "hidden" }, style]}><Pattern opacity={0.08} />{children}</View>;
}
export const rowStyle: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 16, borderBottomWidth: 1, borderBottomColor: color.line };
export const inputStyle: TextStyle = { ...type.body, lineHeight: undefined, color: color.ink, backgroundColor: color.sunk, borderRadius: 28, height: 56, paddingHorizontal: 20 };
