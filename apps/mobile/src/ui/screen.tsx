import { useIsFocused } from "expo-router";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { View } from "react-native";
import { Wash } from "./parts.tsx";
import { useColor } from "./theme.ts";

/** One column, as wide as a phone; on a tablet it stays in the middle. `wash` puts warm light behind it, with or without the pattern. */
export function Screen({ children, top = true, wash }: { children: ReactNode; top?: boolean; wash?: "plain" | "pattern" }) {
  const insets = useSafeAreaInsets(), color = useColor();
  return (
    <View style={{ flex: 1, backgroundColor: color.paper, alignItems: "center" }}>
      {wash && <Wash pattern={wash === "pattern"} />}
      <View style={{ flex: 1, width: "100%", maxWidth: 640, paddingTop: top ? insets.top : 0 }}>{children}</View>
    </View>
  );
}
/** White clock and battery, for a screen that begins with a colour, as long as it is the one in front. */
export const LightBar = () => (useIsFocused() ? <StatusBar style="light" /> : null);
