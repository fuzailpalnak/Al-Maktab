import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { initial } from "../study/names.ts";
import { Star, T } from "./parts.tsx";
import { script, useColor } from "./theme.ts";

/** A note that can only be read. What stands under it are its `children`. */
export function NoteLine({ who, body, quote, lang = "ar", children }: { who: string; body: string; quote?: string; lang?: string; children: ReactNode }) {
  const color = useColor();
  return (
    <View style={{ flexDirection: "row", gap: 12 }}>
      <Star size={36}>{initial(who)}</Star>
      <View style={{ flex: 1 }}>
        {!!quote && <Text style={[script(lang, 21), { color: color.accent, alignSelf: "flex-start" }]}>{quote}</Text>}
        <T>{body}</T>{children}
      </View>
    </View>
  );
}
