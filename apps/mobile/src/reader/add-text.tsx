import { useEffect, useRef, useState, type ComponentRef } from "react";
import { BackHandler, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SaidHere } from "../study/model.ts";
import { isAlone, under } from "../study/names.ts";
import { KINDS, type Choice, type SaidKind } from "../study/said.ts";
import { FindText } from "../ui/find-text.tsx";
import { Button, Icon, IconButton, T } from "../ui/parts.tsx";
import { SaidCard } from "../ui/said-card.tsx";
import { TeacherStars } from "../ui/teachers.tsx";
import { script, type, useColor } from "../ui/theme.ts";

/** A mentioned text and the note on it while they are being written. Kept on the phone like any note that is not saved yet. */
export interface Adding {
  kind: SaidKind; /** What was typed to find it */ typed: string; said: SaidHere | null; /** As it was chosen just now */ choice: Choice | null; body: string;
  /** The note that is being changed */ editing: string | null;
}
export const begin = (kind: SaidKind, before: Adding | null): Adding => (before && !before.editing ? { ...before, ...(before.kind !== kind && { kind, typed: "", said: null, choice: null }) } : { kind, typed: "", said: null, choice: null, body: "", editing: null });
export const withChoice = (a: Adding, c: Choice): Adding => ({ ...a, choice: c, said: { kind: a.kind, key: c.key, words: a.typed.trim(), text: c } });

interface Props {
  adding: Adding; onChange: (next: Adding) => void; onClose: () => void; onSave: () => void; onDelete: () => void; saving: boolean; failed: boolean;
  /** The words it was mentioned at; empty for the whole text */ quote: string; lang: string; /** What the note is on: verse, hadith, text … */ noun: string; /** Its key */ target: string;
  names: string[]; onTeachers: () => void;
}
/** One screen for one thought: the text that was mentioned on top, the note on it below, and one button that saves both. Either can come first. */
export function AddText({ adding, onChange, onClose, onSave, onDelete, saving, failed, quote, lang, noun, target, names, onTeachers }: Props) {
  const color = useColor(), { height } = useWindowDimensions(), insets = useSafeAreaInsets(), { kind, said, body, editing } = adding, { one } = KINDS[kind], alone = isAlone(names), own = !!said && !said.key, up = useKeyboardState((k) => k.isVisible) && Platform.OS !== "web";
  const [finding, setFinding] = useState(false), field = useRef<ComponentRef<typeof TextInput>>(null), chosen = !!said;
  useEffect(() => { if (!chosen) return; const t = setTimeout(() => field.current?.focus(), 300); return () => clearTimeout(t); }, [chosen]); // next comes what was said about it
  useEffect(() => {
    if (Platform.OS === "web") return; // a browser has no such button
    const back = BackHandler.addEventListener("hardwareBackPress", () => { onClose(); return true; });
    return () => back.remove();
  }, [onClose]);
  const small = finding && !said && height < 760; // beside the keyboard there is room only for what was found, and the note
  return (
    <Animated.View testID="add-text" entering={FadeInDown.duration(220)} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: color.card }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 8, paddingRight: 12, paddingTop: 4 }}>
        <IconButton icon="back" label="Back to the book" fill="transparent" onPress={onClose} />
        <View style={{ flex: 1 }}>
          <T as="title" accessibilityRole="header" style={{ fontSize: 24, lineHeight: 28 }}>{editing ? "Change this note" : `Add a ${one}`}</T>
          <Text numberOfLines={1}><T as="small" tone={color.soft}>{`${alone ? "For" : "Mentioned on"} ${quote ? "" : `the whole ${noun}`}`}</T>{!!quote && <Text style={[script(lang, lang === "ar" ? 17 : 14), { lineHeight: undefined, color: color.accent }]}>{quote}</Text>}</Text>
        </View>
        {up && <IconButton icon="keyboard" label="Close the keyboard" onPress={() => Keyboard.dismiss()} />}
        {editing && <Button look="bare" tone={color.accent} onPress={onDelete}>Delete</Button>}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16 }}>
        <T as="smallStrong" style={{ paddingBottom: 8 }}>{said ? (alone ? `The ${one}` : `The ${one} the teacher mentioned`) : alone ? `Which ${one} is it?` : `Which ${one} did the teacher mention?`}</T>
        {said ? <SaidCard said={said} right={<Button look="bare" tone={color.accent} label={`Choose another ${one}`} style={{ marginTop: -8 }} onPress={() => onChange({ ...adding, typed: adding.typed || said.words, said: null, choice: null })}>Change</Button>} />
          : <FindText kind={kind} typed={adding.typed} onType={(typed) => onChange({ ...adding, typed })} without={target} pick={`This is the ${one}`} focus onFocus={setFinding}
            onPick={(c) => onChange(withChoice(adding, c))} onOwn={() => onChange({ ...adding, choice: null, said: { kind, key: null, words: adding.typed.trim(), text: null } })} />}
      </ScrollView>
      <View style={{ borderTopWidth: 1, borderTopColor: color.line, paddingHorizontal: 20, paddingTop: 12, paddingBottom: up ? 12 : Math.max(insets.bottom, 12) }}>
        <T as="smallStrong" style={{ paddingBottom: 8 }}>{`Your note on this ${one}`}</T>
        <TextInput ref={field} multiline value={body} onChangeText={(text) => onChange({ ...adding, body: text })} textAlignVertical="top" accessibilityLabel={`Your note on this ${one}`}
          placeholder={alone ? "How does it connect?" : "What did the teacher say about it?"} placeholderTextColor={color.soft}
          style={[type.body, { minHeight: 56, maxHeight: small ? 56 : 128, color: color.ink, backgroundColor: color.sunk, borderRadius: 28, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 }]} />
        {!small && <>
          <T as="small" tone={failed ? color.accent : color.soft} accessibilityLiveRegion="polite" style={{ paddingTop: 8 }}>{failed ? "It couldn't be saved. Try again." : !said ? `Choose the ${one} above, then save both together.` : own ? `Saved together. Choose the right ${one} later, in Notes.` : `Saved together: on this ${noun}${noun === one ? " and on the one mentioned" : ` and on the ${one}`}.`}</T>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 4 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${under(names)}. Change or add a teacher`} onPress={onTeachers} style={({ pressed }) => ({ flex: 1, minHeight: 56, flexDirection: "row", alignItems: "center", gap: 8, opacity: pressed ? 0.6 : 1 })}>
              <TeacherStars names={names} size={32} /><T as="smallStrong" style={{ flexShrink: 1 }} numberOfLines={2}>{under(names)}</T><Icon name="down" size={16} />
            </Pressable>
            <Button look="main" big disabled={!said} busy={saving} onPress={onSave}>Save</Button>
          </View>
        </>}
      </View>
    </Animated.View>
  );
}

interface SavedProps { said: SaidHere; /** Whether anything was written about it */ noted: boolean; noun: string; quote: string; names: string[]; onUndo: () => void; /** To its page in Notes */ onSee: () => void; /** To the note on the book that was begun before */ onGoOn?: (() => void) | undefined }
/** After saving: that it is done, and where it can be found from now on. */
export function SavedText({ said, noted, noun, quote, names, onUndo, onSee, onGoOn }: SavedProps) {
  const color = useColor(), { one } = KINDS[said.kind], own = !said.key;
  const line = (icon: "book" | "note", text: string, next?: boolean) => <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 }}><Icon name={icon} tone={color.accent} /><T style={{ flex: 1 }}>{text}</T>{next && <Icon name="next" size={18} />}</View>;
  return (
    <View testID="saved-text" accessibilityLiveRegion="polite">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <TeacherStars names={names} size={36} />
        <View style={{ flex: 1 }}><T as="title" style={{ fontSize: 24, lineHeight: 28 }}>{own ? "Your words are saved" : noted ? `The ${one} and your note are saved` : `The ${one} is saved`}</T><T as="small" tone={color.soft}>{own ? under(names) : `${under(names)}, in two places`}</T></View>
        <Button look="bare" onPress={onUndo}>Undo</Button>
      </View>
      <View style={{ borderBottomWidth: 1, borderBottomColor: color.line, marginTop: 4 }}>{line("book", `On this ${noun}${quote ? `, on ${quote}` : ""}`)}</View>
      <Pressable accessibilityRole="button" onPress={onSee} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>{line("note", own ? `Choose the right ${one} in Notes` : said.kind === "quran" ? `On the verse ${said.text?.name ?? ""}, in Notes` : `On the ${one}, in Notes`, true)}</Pressable>
      {onGoOn && <Button big style={{ marginTop: 8 }} onPress={onGoOn}>Go on with the note you began</Button>}
    </View>
  );
}
