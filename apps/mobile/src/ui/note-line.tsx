import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { T } from "./parts.tsx";
import { script, useColor } from "./theme.ts";

/** A note that can only be read. What stands under it are its `children`. */
export function NoteLine({ body, quote, lang = "ar", children }: { body: string; quote?: string; lang?: string; children: ReactNode }) {
  const color = useColor();
  return (
    <View>
      {!!quote && <Text style={[script(lang, 21), { color: color.accent, alignSelf: "flex-start" }]}>{quote}</Text>}
      <T>{body}</T>{children}
    </View>
  );
}
