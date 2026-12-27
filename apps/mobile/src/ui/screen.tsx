import type { ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { View } from "react-native";
import { color } from "./theme.ts";

/** One column, as wide as a phone; on a tablet it stays in the middle. */
export function Screen({ children, top = true }: { children: ReactNode; top?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: color.paper, alignItems: "center" }}>
      <View style={{ flex: 1, width: "100%", maxWidth: 640, paddingTop: top ? insets.top : 0 }}>{children}</View>
    </View>
  );
}
