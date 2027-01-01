import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { T } from "./parts.tsx";
import { script, useColor } from "./theme.ts";

/** A note that can only be read. What stands under it are its `children`. */
export function NoteLine({ body, quote, lang = "ar", over, children }: { body: string; quote?: string; lang?: string; /** The text it is about, over its words */ over?: ReactNode; children: ReactNode }) {
  const color = useColor();
  return (
    <View>
      {!!quote && <Text style={[script(lang, 21), { color: color.accent, alignSelf: "flex-start" }]}>{quote}</Text>}
      {over ? <View style={{ paddingTop: 4, paddingBottom: body ? 10 : 2 }}>{over}</View> : null}{!!body && <T>{body}</T>}{children}
    </View>
  );
}
