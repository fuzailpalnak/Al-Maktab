import { ActivityIndicator, Pressable } from "react-native";
import Svg, { Path } from "react-native-svg";
import { T } from "./parts.tsx";
import { color } from "./theme.ts";

/** Google's own sign, in its own colours: its rules allow no others. */
const G = [
  ["#EA4335", "M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"],
  ["#4285F4", "M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"],
  ["#FBBC05", "M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"],
  ["#34A853", "M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"],
] as const;

export function GoogleButton({ onPress, busy, framed }: { onPress: () => void; busy: boolean; /** On paper, where white needs an edge */ framed?: boolean }) {
  const words = busy ? "Signing you in…" : "Sign in with Google";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={words} accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={onPress}
      style={({ pressed }) => ({ width: "100%", height: 56, borderRadius: 28, flexDirection: "row", gap: 12, alignItems: "center", justifyContent: "center", backgroundColor: color.card, opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.98 : 1 }],
        ...(framed ? { borderWidth: 1, borderColor: "#747775" } : { boxShadow: "0 16px 40px rgba(70,10,6,0.36)" }) })}>
      {busy ? <ActivityIndicator size="small" color={color.accent} /> : <Svg width={20} height={20} viewBox="0 0 48 48">{G.map(([fill, d]) => <Path key={fill} fill={fill} d={d} />)}</Svg>}
      <T as="strong" tone="#1F1F1F">{words}</T>
    </Pressable>
  );
}
