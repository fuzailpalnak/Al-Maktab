import { createContext, use, type ReactNode } from "react";
import { View } from "react-native";
import { useStored } from "../data/use.tsx";
import { initial } from "../study/names.ts";
import { Star } from "./parts.tsx";
import { teacherTones, useColor } from "./theme.ts";

const Everyone = createContext<string[]>([]);
/** Knows everyone studied under, so that each has the same colour on every screen. */
export function Teachers({ children }: { children: ReactNode }) {
  return <Everyone value={useStored((s) => s.allTeachers(), []) ?? []}>{children}</Everyone>;
}

/** A star for each teacher, in a colour of their own. The names stand beside it, so it is only seen. */
export function TeacherStars({ names, size }: { names: string[]; size: number }) {
  const all = use(Everyone), tones = teacherTones(useColor());
  return (
    <View style={{ flexDirection: "row" }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {names.slice(0, 4).map((name, i) => <View key={name} style={{ marginLeft: i ? -2 : 0 }}><Star size={size} fill={tones[Math.max(0, all.indexOf(name)) % tones.length]!}>{initial(name)}</Star></View>)}
    </View>
  );
}
