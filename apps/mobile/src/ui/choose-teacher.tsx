import { useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Teacher } from "../study/model.ts";
import { count, dayOf } from "../study/names.ts";
import { AskProfessor } from "./ask-professor.tsx";
import { Button, Icon, IconButton, rowStyle, sheet, T } from "./parts.tsx";
import { TeacherStars } from "./teachers.tsx";
import { useColor } from "./theme.ts";

interface Props {
  title: string; hint: string; teachers: Teacher[];
  /** Notebooks of those chosen now. Not given when a book is being opened: then nobody is, and the last lesson of each is shown */ chosen?: string[];
  /** This one and nobody else */ onOnly: (teacher: Teacher) => void;
  /** This one too, and no longer this one. Not given where there can be only one */ onAlso?: (teacher: Teacher) => void; onLeave?: (teacher: Teacher) => void;
  onAdd: (name: string) => Promise<void>; onClose: () => void;
}
/** From the bottom: under whom. The same panel when a book is opened, for the lesson, and for one note. */
export function ChooseTeacher({ title, hint, teachers, chosen, onOnly, onAlso, onLeave, onAdd, onClose }: Props) {
  const color = useColor(), insets = useSafeAreaInsets(), { height } = useWindowDimensions();
  const [adding, setAdding] = useState(false), asking = adding || !teachers.length, isOn = (t: Teacher) => !!chosen?.some((id) => t.ids.includes(id));
  const several = teachers.filter(isOn).length > 1;
  return (
    <Animated.View entering={SlideInDown.duration(260)} accessibilityViewIsModal style={{ ...sheet, backgroundColor: color.card, paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 20) }}>
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48, gap: 8 }}>
        <T as="title" style={{ flex: 1, fontSize: 24, lineHeight: 28 }} accessibilityRole="header">{!teachers.length ? "I am studying this book under" : adding ? "Another teacher" : title}</T>
        <IconButton icon="close" label="Close" fill="transparent" tone={color.soft} style={{ marginRight: -12 }} onPress={onClose} />
      </View>
      {asking ? (
        <View style={{ paddingTop: 12, gap: 12 }}>
          <AskProfessor focus action={chosen ? "Add" : "Open"} onChoose={(name) => onAdd(name).then(() => setAdding(false))} />
          <T as="small" tone={color.soft}>Type a name once. After that it is here to choose.</T>
        </View>
      ) : <>
        <ScrollView style={{ maxHeight: height * 0.45, flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          {teachers.map((t, i) => {
            const on = isOn(t);
            return (
              <View key={t.id} style={{ ...rowStyle, borderBottomColor: color.line, gap: 8, minHeight: 64 }}>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onOnly(t)} style={({ pressed }) => ({ flex: 1, minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, opacity: pressed ? 0.6 : 1 })}>
                  <TeacherStars names={[t.name]} size={38} />
                  <View style={{ flex: 1 }}>
                    <T as="strong" tone={on ? color.accent : color.ink} numberOfLines={2}>{t.name}</T>
                    <T as="small" tone={color.soft}>{chosen ? (t.notes ? count(t.notes, "note") : "No notes yet") : i ? `Last lesson ${dayOf(t.at)}` : dayOf(t.at).replace(/^./, (c) => c.toUpperCase())}</T>
                  </View>
                  {!chosen && !i && <View style={{ paddingHorizontal: 12, paddingVertical: 4, borderRadius: 14, backgroundColor: color.accentTint }}><T as="smallStrong" tone={color.accent}>Last time</T></View>}
                </Pressable>
                {onAlso && !on && <Button look="tint" icon="plus" label={`Also ${t.name}`} onPress={() => onAlso(t)}>Also</Button>}
                {onLeave && on && several && <Button look="bare" label={`Remove ${t.name}`} onPress={() => onLeave(t)}>Remove</Button>}
                {on && <Icon name="check" tone={color.accent} />}
              </View>
            );
          })}
        </ScrollView>
        <Pressable accessibilityRole="button" onPress={() => setAdding(true)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, opacity: pressed ? 0.6 : 1 })}>
          <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: color.button }}><Icon name="plus" size={18} tone={color.ink} /></View>
          <T as="strong">Another teacher</T>
        </Pressable>
        <T as="small" tone={color.soft} style={{ paddingTop: 4 }} accessibilityLiveRegion="polite">{hint}</T>
        {chosen && <Button look="main" big style={{ marginTop: 16 }} onPress={onClose}>Done</Button>}
      </>}
    </Animated.View>
  );
}
