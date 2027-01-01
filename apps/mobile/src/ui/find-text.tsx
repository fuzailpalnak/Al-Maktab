import { useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Keyboard, Pressable, Text, TextInput, View } from "react-native";
import { useShamela, useStore } from "../data/use.tsx";
import { findVerses, isEnough, KINDS, litIn, type Choice, type SaidKind } from "../study/said.ts";
import { Button, Icon, T } from "./parts.tsx";
import { Source } from "./said-card.tsx";
import { script, type, useColor } from "./theme.ts";

interface Found {
  /** Of what was typed when it was looked for */ typed: string; own: Choice[]; far: Choice[]; /** Shamela is being asked */ busy: boolean;
  /** It could not be */ failed: boolean; /** In all, of which only some are shown */ many: number; /** Only a surah was named */ number: boolean;
}
const NOTHING: Found = { typed: "", own: [], far: [], busy: false, failed: false, many: 0, number: false };

/** Looks for what is typed: a verse in the whole Quran, anything else in the books here and then in Shamela. */
function useFound(kind: SaidKind, typed: string, without: string): Found & { enough: boolean; again: () => void } {
  const store = useStore(), shamela = useShamela(), [found, setFound] = useState(NOTHING), [tries, setTries] = useState(0);
  const enough = kind === "quran" ? typed.trim().length > 1 : isEnough(typed);
  useEffect(() => {
    if (!enough) { setFound(NOTHING); return; }
    let live = true, stop = () => {};
    const later = setTimeout(() => void (async () => {
      if (kind === "quran") { const { verses, many, number } = findVerses(typed); setFound({ ...NOTHING, typed, own: verses, many, number }); return; }
      const own = await store.textsWith(typed, without).catch((e: unknown) => { console.error(e); return []; });
      if (!live) return;
      setFound({ ...NOTHING, typed, own, busy: true });
      const asked = shamela.passages(typed, kind);
      stop = asked.stop;
      try { const far = await asked.found; if (live) setFound({ ...NOTHING, typed, own, far }); }
      catch (e) { if (live) setFound({ ...NOTHING, typed, own, failed: true }); console.warn(e); }
    })(), kind === "quran" ? 150 : 600); // Shamela is not asked at every letter
    return () => { live = false; clearTimeout(later); stop(); };
  }, [store, shamela, kind, typed, without, enough, tries]);
  return { ...found, enough, again: () => setTries((n) => n + 1) };
}

interface Props {
  kind: SaidKind; typed: string; onType: (typed: string) => void; /** The text the note is on */ without: string; onPick: (choice: Choice) => void;
  /** On the button under a passage that is open */ pick: string; /** Goes on with the words alone; not offered where that was done before */ onOwn?: (() => void) | undefined; focus?: boolean; onFocus?: (on: boolean) => void;
}
/** The field for a few words of a text, and what was found with them. It says at each moment where is being looked, and what a tap does. */
export function FindText({ kind, typed, onType, without, onPick, pick, onOwn, focus, onFocus }: Props) {
  const color = useColor(), { field, how, one } = KINDS[kind], { typed: of, own, far, busy, failed, many, number, enough, again } = useFound(kind, typed, without);
  const [open, setOpen] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // once the screen has come up: until then the field typed in before keeps the keyboard
  useEffect(() => { if (!focus) return; const t = setTimeout(() => input.current?.focus(), 300); return () => clearTimeout(t); }, [focus]);
  useEffect(() => setOpen(null), [of]);
  const ready = enough && of === typed, nothing = ready && !busy && !failed && !own.length && !far.length, all = [...own, ...far], first = all[0]?.key;
  const row = (c: Choice) => {
    const shown = (open ?? first) === c.key;
    return (
      <View key={c.key} testID="choice" style={{ borderBottomWidth: 1, borderBottomColor: color.line }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: shown }} onPress={() => { Keyboard.dismiss(); setOpen(c.key); }} style={({ pressed }) => ({ paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
          <T as="smallStrong" name>{c.name}</T>
          <Source author={c.author} ref_={c.ref} />
          <Lit text={shown ? c.around : around(c.text, of)} typed={of} whole={shown} />
        </Pressable>
        {shown && <Button look="tint" style={{ marginBottom: 12 }} onPress={() => onPick(c)}>{pick}</Button>}
      </View>
    );
  };
  return (
    <View>
      <TextInput ref={input} value={typed} onChangeText={onType} autoCorrect={false} autoCapitalize="none" accessibilityLabel={field} placeholder={field} placeholderTextColor={color.soft} returnKeyType="search" maxLength={300}
        onFocus={() => onFocus?.(true)} onBlur={() => onFocus?.(false)}
        style={[type.body, { lineHeight: undefined, fontSize: 18, height: 56, paddingHorizontal: 20, borderRadius: 28, color: color.ink, backgroundColor: color.sunk }]} />
      <View accessibilityLiveRegion="polite" style={{ paddingTop: 8 }}>
        {!enough && <T as="small" tone={color.soft} style={{ paddingHorizontal: 4 }}>{how}</T>}
        {enough && !ready && <Line icon={<ActivityIndicator size="small" color={color.accent} />} title="Searching…" />}
        {ready && number && <Line title="Which verse of it?" text="Add its number, such as baqarah 255." />}
        {ready && own.length > 0 && <T as="small" tone={color.soft}>{kind !== "quran" ? "Found in your books. Tap one to read more of it." : many > own.length ? `${many} verses have these words. One more word will help.` : "Found in the Qur’an."}</T>}
        {ready && kind === "quran" && own.map((c) => (
          <View key={c.key} testID="choice" style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: color.line }}>
            <View style={{ flex: 1 }}><T as="smallStrong">{c.name}</T><Lit text={around(c.text, of)} typed={of} /></View>
            <Button look="tint" label={`This one: ${c.name}`} onPress={() => onPick(c)}>This one</Button>
          </View>
        ))}
        {ready && kind !== "quran" && own.map(row)}
        {ready && busy && <Line icon={<ActivityIndicator size="small" color={color.accent} />} title="Searching in Shamela" text={own.length ? undefined : "Your books do not have these words."} />}
        {ready && far.length > 0 && <T as="small" tone={color.soft} style={{ paddingTop: own.length ? 16 : 0 }}>Found in Shamela. Tap one to read more of it.</T>}
        {ready && far.map(row)}
        {nothing && !number && <Line title="Nothing found with these words" text={kind === "quran" ? "Try fewer words, or the surah and number." : "Try fewer words, or another part of it."} />}
        {ready && failed && <View style={{ flexDirection: "row", alignItems: "center" }}><View style={{ flex: 1 }}>
          <Line icon={<Icon name="offline" size={22} tone={color.accent} />} title="Shamela cannot be reached" text={own.length ? "Only your books were searched. Check your internet." : "Not found in your books. Check your internet."} /></View><Button look="bare" tone={color.accent} onPress={again}>Try again</Button></View>}
        {ready && !busy && kind !== "quran" && onOwn && (
          <Pressable accessibilityRole="button" onPress={onOwn} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, marginTop: 12, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 20, backgroundColor: color.button, opacity: pressed ? 0.6 : 1 })}>
            <Icon name="edit" tone={color.ink} /><View style={{ flex: 1 }}><T as="strong">Use only my words for now</T><T as="small" tone={color.soft}>{`${failed ? "When you are online, choose" : "No time, or not sure? Choose"} the right ${one} later, in Notes.`}</T></View>
          </Pressable>
        )}
      </View>
    </View>
  );
}
function Line({ icon, title, text }: { icon?: React.ReactNode; title: string; text?: string | undefined }) {
  const color = useColor();
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 6 }}>{icon}<View style={{ flex: 1 }}><T as="strong">{title}</T>{!!text && <T as="small" tone={color.soft}>{text}</T>}</View></View>;
}
/** A long verse from a little before the words that were typed. */
function around(text: string, typed: string): string {
  const words = litIn(text, typed), at = words.findIndex((w, i) => w.lit && (words[i + 1]?.lit ?? true));
  return at > 3 ? `… ${words.slice(at - 1).map((w) => w.text).join(" ")}` : text;
}
/** A text with the words in red that were typed. */
function Lit({ text, typed, whole }: { text: string; typed: string; whole?: boolean }) {
  const color = useColor();
  return <Text {...(!whole && { numberOfLines: 1 })} style={[script("ar", 21), { color: color.ink }]}>{litIn(text, typed).map((w, i) => <Text key={i} style={w.lit ? { color: color.accent } : undefined}>{`${i ? " " : ""}${w.text}`}</Text>)}</Text>;
}
