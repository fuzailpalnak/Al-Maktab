import { useRouter } from "expo-router";
import { useId, type ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop, type SvgProps } from "react-native-svg";
import { titleOf } from "../study/names.ts";
import type { Title } from "@almaktab/contracts";
import { touch } from "./touch.ts";
import { color, coverOf, font, night, press, rubric, script, type, useColor, type Colors, type Tones } from "./theme.ts";

export function T({ as = "body", tone, style, name, ...props }: TextProps & { as?: keyof typeof type; tone?: string; /** The name of a book: set in Arabic letters when it is Arabic */ name?: boolean }) {
  const color = useColor(), arabic = name && /^[^\p{L}]*\p{Script=Arabic}/u.test(String(props.children)), size = type[as].fontSize!;
  return <Text {...props} style={[type[as], { color: tone ?? color.ink }, style, arabic && { fontFamily: font.arabic, fontSize: Math.round(Math.min(size, 20) * 1.15), lineHeight: Math.round(Math.min(size, 20) * 1.95), writingDirection: "rtl", textAlign: "left" }]} />;
}

/** The eight-pointed star: two squares, one turned. */
const star = (r: number, cx: number, cy: number) => Array.from({ length: 16 }, (_, i) => {
  const at = i % 2 ? r * Math.cos(Math.PI / 4) / Math.cos(Math.PI / 8) : r, a = i * Math.PI / 8;
  return `${i ? "L" : "M"}${(cx + at * Math.cos(a)).toFixed(1)} ${(cy + at * Math.sin(a)).toFixed(1)}`;
}).join("") + "Z";
export const STAR = star(50, 50, 50);

export function Star({ size, fill, children }: { size: number; fill?: string; children?: ReactNode }) {
  const color = useColor();
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: "absolute" }}><Path d={STAR} fill={fill ?? color.ink} /></Svg>
      {typeof children === "string" ? <T as={size > 40 ? "strong" : "smallStrong"} tone={color.onInk}>{children}</T> : <View>{children}</View>}
    </View>
  );
}

/** Between two sections, with the star; between the parts of one, only the line. */
export function Rule({ star }: { star?: boolean }) {
  const { line, accent } = useColor(), half = <View style={{ flex: 1, height: 1, backgroundColor: line }} />;
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{half}{star && <><Star size={12} fill={accent} />{half}</>}</View>;
}

/** The star in eight points, the first at the top; `lit` of them shine. */
const POINTS = Array.from({ length: 8 }, (_, i) => {
  const at = (r: number, k: number) => `${(50 + r * Math.sin(k * Math.PI / 8)).toFixed(2)} ${(50 - r * Math.cos(k * Math.PI / 8)).toFixed(2)}`;
  return `M50 50L${at(37.5, 2 * i - 1)}L${at(49, 2 * i)}L${at(37.5, 2 * i + 1)}Z`;
});
export function PointStar({ size, lit, label }: { size: number; lit: number; label?: string }) {
  return (
    <View accessible={!!label} accessibilityLabel={label} accessibilityElementsHidden={!label} importantForAccessibility={label ? "yes" : "no-hide-descendants"}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        {POINTS.map((d, i) => <Path key={i} d={d} fill={i < lit ? color.accent : color.unlit} stroke={color.paper} strokeWidth={size > 100 ? 1.4 : 2} />)}
      </Svg>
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
const over: ViewStyle = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, pointerEvents: "none" };
/**
 * A drawing over all of what it stands in. The view around it is needed: on a phone "100%" leaves out the padding
 * of what it stands in, and in a browser it does not, so without it a padded card is only partly covered.
 */
const Drawing = ({ children, ...props }: SvgProps) => <View style={over}><Svg style={over} width="100%" height="100%" {...props}>{children}</Svg></View>;
/** Gradients are found by name, and in a browser all drawings share their names. */
const useName = () => `g${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
/** Stars and crosses, ruled lightly behind what stands on it, fading away from the top or from the top right corner. */
export function Pattern({ opacity, tile = 52, tone = "#FFFFFF", fade = "down", size = [396, 308] }: { opacity: number; tile?: number; tone?: string; fade?: "down" | "corner"; size?: readonly [number, number] }) {
  const name = useName(), [w, h] = size;
  return (
    <Drawing viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMaxYMin slice">
      <Defs>
        <LinearGradient id={name} gradientUnits="userSpaceOnUse" x1={w} y1={0} x2={fade === "corner" ? w * 0.7 : w} y2={fade === "corner" ? h * 0.7 : h}>
          <Stop offset="0" stopColor={tone} stopOpacity={opacity} /><Stop offset="1" stopColor={tone} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d={lattice(w, h, tile)} stroke={`url(#${name})`} fill="none" />
    </Drawing>
  );
}
/** A surface with light on it. `glow` spreads it from a point near the top, `down` lets it fall straight, otherwise it falls from the left. */
export function Surface({ tones, glow, down }: { tones: Tones; glow?: boolean; down?: boolean }) {
  const name = useName(), stops = tones.map((t, i) => <Stop key={i} offset={["0", "0.48", "1"][i]!} stopColor={t} />);
  return (
    <Drawing viewBox="0 0 100 100" preserveAspectRatio="none">
      <Defs>{glow ? <RadialGradient id={name} gradientUnits="userSpaceOnUse" cx={50} cy={30} fx={50} fy={30} r={90}>{stops}</RadialGradient>
        : <LinearGradient id={name} gradientUnits="userSpaceOnUse" x1={down ? 0 : 20} y1={0} x2={down ? 0 : 80} y2={100}>{stops}</LinearGradient>}</Defs>
      <Rect width={100} height={100} fill={`url(#${name})`} />
    </Drawing>
  );
}
/** What scrolls fades away behind something that floats at the bottom. `height` is how long the fading is. */
export function Fade({ height = 40, tone }: { height?: number; tone?: string }) {
  const color = useColor(), name = useName(), paper = tone ?? color.paper;
  return (
    <View style={over}>
      <Svg width="100%" height={height} viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs><LinearGradient id={name} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={paper} stopOpacity={0} /><Stop offset="1" stopColor={paper} /></LinearGradient></Defs>
        <Rect width={100} height={100} fill={`url(#${name})`} />
      </Svg>
      <View style={{ flex: 1, backgroundColor: paper }} />
    </View>
  );
}
/** The first page of a part of the app: paper with warm light, and the pattern if there is little else on it. */
export function Wash({ pattern }: { pattern?: boolean }) {
  const name = useName();
  return (
    <View style={{ ...over, bottom: undefined, height: 480 }}>
      <Svg style={over} width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs><RadialGradient id={name} gradientUnits="userSpaceOnUse" cx={80} cy={0} fx={80} fy={0} r={100}>
          <Stop offset="0" stopColor={color.warm} /><Stop offset="1" stopColor={color.warm} stopOpacity={0} />
        </RadialGradient></Defs>
        <Rect width={100} height={100} fill={`url(#${name})`} />
      </Svg>
      {pattern && <Pattern tone={color.accent} opacity={0.16} fade="corner" size={[390, 480]} />}
    </View>
  );
}
/** Comes in from just below; things that belong together one after the other. Still when the phone asks for less motion. */
export function Rise({ after = 0, style, children }: { after?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return <Animated.View entering={FadeInDown.delay(after).duration(420)} style={style}>{children}</Animated.View>;
}
/** The page of a book that was just opened: there at once, and at rest a moment later. */
export function Settle({ children }: { children: ReactNode }) {
  return <Animated.View entering={FadeInDown.duration(320).withInitialValues({ opacity: 0, transform: [{ translateY: 14 }] })} style={{ flex: 1 }}>{children}</Animated.View>;
}

const ICONS = {
  back: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7", up: "M5 15l7-7 7 7", down: "M5 9l7 7 7-7", close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14", check: "M5 12.5l4.5 4.5L19 7.5", edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4", list: "M4 6h16M4 12h16M4 18h10",
  book: "M12 6.5C10 5 7 4.5 3.5 4.5v13c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2v-13C17 4.5 14 5 12 6.5zM12 6.5v13", cards: "M8 8h12v12H8zM16 8V4H4v12h4",
  note: "M6 3h9l4 4v14H6zM15 3v4h4M9.5 12h6M9.5 16h6",
  phone: "M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM11 18h2",
  cloud: "M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 10.6a4 4 0 0 1-.5 7.9z",
  help: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.4 9.6a2.6 2.6 0 1 1 3.8 2.3c-.8.4-1.2.9-1.2 1.8M12 16.8v.1",
  bin: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5",
  link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
  speech: "M4 5h16v11H10l-5 4v-4H4z", offline: "M3 3l18 18M7 18.5a4.5 4.5 0 0 1-.6-8.96M10 5.5a6 6 0 0 1 8 5.1 4 4 0 0 1 2.6 5.4",
  bookmark: "M7 4h10v16l-5-4-5 4z", keyboard: "M3 5h18v10H3zM7 8.5h.1M12 8.5h.1M17 8.5h.1M8.5 11.7h7M9 18.5l3 2.5 3-2.5",
  person: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 3.5-6 8-6s8 2 8 6",
};
export type IconName = keyof typeof ICONS;
export function Icon({ name, size = 20, tone, solid }: { name: IconName; size?: number; tone?: string; /** Filled, not only drawn */ solid?: boolean }) {
  const color = useColor();
  return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={ICONS[name]} stroke={tone ?? color.soft} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill={solid ? tone ?? color.soft : "none"} /></Svg>;
}

export function IconButton({ icon, label, onPress, tone, fill, disabled, solid, style }: { icon: IconName; solid?: boolean; label: string; onPress: () => void; disabled?: boolean; tone?: string; fill?: string; style?: StyleProp<ViewStyle> }) {
  const color = useColor();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={!!disabled} onPress={() => { touch.tick(); onPress(); }} hitSlop={4}
      style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: fill ?? color.button, opacity: disabled ? 0.4 : pressed ? 0.6 : 1, transform: [{ scale: pressed ? 0.94 : 1 }] }, style]}>
      <Icon name={icon} tone={tone ?? color.ink} solid={!!solid} />
    </Pressable>
  );
}

/** `on` is a choice that is made; `quiet` the same one when it is not. */
type Look = "main" | "quiet" | "tint" | "bare" | "on" | "light";
const lookOf = (look: Look, c: Colors) => ({
  main: { fill: "transparent", tone: color.onAccent }, quiet: { fill: c.button, tone: c.ink }, light: { fill: color.card, tone: color.ink },
  tint: { fill: c.accentTint, tone: c.accent }, bare: { fill: "transparent", tone: c.soft }, on: { fill: c.accent, tone: c.onChoice },
})[look];
export function Button({ children, onPress, look = "quiet", icon, after, big, disabled: off, busy, style, tone: own, label }: { /** Read aloud instead of the words */ label?: string; /** Instead of the look's own */ tone?: string; children: string; onPress: () => void; look?: Look; icon?: IconName; /** After the words */ after?: IconName; big?: boolean; disabled?: boolean; /** What it began is not done yet */ busy?: boolean; style?: StyleProp<ViewStyle> }) {
  const c = useColor(), made = lookOf(look, c), disabled = off && !busy;
  const { fill, tone } = disabled ? { fill: c.line, tone: c.soft } : { fill: made.fill, tone: own ?? made.tone };
  return (
    <Pressable accessibilityRole="button" {...(label && { accessibilityLabel: label })} accessibilityState={{ disabled: !!off || !!busy, busy: !!busy, ...(look === "on" && { selected: true }) }} disabled={!!off || !!busy} onPress={() => { touch.tick(); onPress(); }}
      style={({ pressed }) => [{ height: big ? 56 : 44, borderRadius: 28, paddingHorizontal: look === "bare" ? 8 : big ? 24 : 18, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", backgroundColor: fill, opacity: pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.97 : 1 }], ...(big && look === "main" && !disabled && { boxShadow: "0 10px 24px rgba(168,36,28,0.24)" }) }, style]}>
      {look === "main" && !disabled && <View style={[over, { borderRadius: 28, overflow: "hidden" }]}><Surface tones={press} down /></View>}
      {busy ? <ActivityIndicator size="small" color={tone} /> : icon && <View><Icon name={icon} size={16} tone={tone} /></View>}
      <T as={big ? "strong" : "smallStrong"} tone={tone} numberOfLines={1}>{children}</T>
      {after && <View><Icon name={after} size={18} tone={tone} /></View>}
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
          {!!title && <T as="title" name style={{ fontSize: 24, lineHeight: 28 }} numberOfLines={1} accessibilityRole="header">{title}</T>}
          {!!sub && <T as="small" tone={color.soft} numberOfLines={1}>{sub}</T>}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

/** A title in its own script. */
export function OwnTitle({ title, name, size, style }: { title: Title; name: string; size: number; style?: StyleProp<TextStyle> }) {
  const { script: own, roman } = titleOf(title, name);
  const text = own?.text ?? roman, fit = Math.round(size * (text.length > 30 ? 0.65 : text.length > 16 ? 0.8 : 1));
  return <Text numberOfLines={3} style={[script(own?.lang ?? "en", fit), { color: "#FFFFFF" }, style]}>{text}</Text>;
}
/** A book drawn from its title. */
export function Cover({ id, title, name, height, foot = 0 }: { id: number; title: Title; name: string; height: number; /** Room at the bottom for what lies on it */ foot?: number }) {
  return (
    <View style={{ height, borderTopLeftRadius: 4, borderBottomLeftRadius: 4, borderTopRightRadius: 16, borderBottomRightRadius: 16, overflow: "hidden", justifyContent: "center", paddingLeft: 18, paddingRight: 12, paddingBottom: foot, boxShadow: "0 10px 24px rgba(40,24,16,0.18)" }}>
      <Surface tones={coverOf(id)} /><Pattern opacity={0.3} fade="corner" size={[165, 188]} tile={42} /><Fold />
      <OwnTitle title={title} name={name} size={24} style={{ textAlign: "center" }} />
    </View>
  );
}
/** Where a cover bends, at the spine. */
export const Fold = ({ width = 6 }: { width?: number }) => <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width, backgroundColor: "rgba(0,0,0,0.16)" }} />;
export function Spine({ id, small }: { id: number; small?: boolean }) {
  return (
    <View style={{ width: small ? 28 : 44, height: small ? 38 : 60, borderRadius: small ? 6 : 8, borderTopLeftRadius: 2, borderBottomLeftRadius: 2, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
      <Surface tones={coverOf(id)} />{!small && <Star size={20} fill="rgba(255,255,255,0.5)" />}
    </View>
  );
}

/** A book, by the colour of its cover. */
export const Slip = ({ book }: { book: number }) => <View style={{ width: 12, height: 17, borderRadius: 3, borderTopLeftRadius: 1, borderBottomLeftRadius: 1, backgroundColor: coverOf(book)[1] }} />;

export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ borderRadius: 28, overflow: "hidden" }, style]}><Surface tones={night} /><Pattern opacity={0.14} />{children}</View>;
}
/** The app's own red, edge to edge. */
export const Rubric = ({ pattern = 0.2 }: { pattern?: number }) => <><Surface tones={rubric} glow /><Pattern opacity={pattern} size={[390, 844]} tile={56} /></>;
export const rowStyle: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 16, borderBottomWidth: 1, borderBottomColor: color.line };
export const inputStyle: TextStyle = { ...type.body, lineHeight: undefined, color: color.ink, backgroundColor: color.sunk, borderRadius: 28, height: 56, paddingHorizontal: 20 };
/** Comes up from the bottom, over the text. */
export const sheet = { backgroundColor: color.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, boxShadow: "0 -12px 40px rgba(60,30,20,0.14)" } as const satisfies ViewStyle;
