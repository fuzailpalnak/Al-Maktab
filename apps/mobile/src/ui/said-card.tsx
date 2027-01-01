import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { Note, SaidHere } from "../study/model.ts";
import { AWAY, isAlone } from "../study/names.ts";
import { KINDS, OWN, type Said } from "../study/said.ts";
import { Icon, Slip, T } from "./parts.tsx";
import { NoteMeta } from "./note-meta.tsx";
import { script, useColor } from "./theme.ts";

/** The mentioned text in a few lines: what it is, where it stands, and how it begins. */
export function SaidCard({ said, label, right, onPress }: { said: SaidHere; /** Over it, in a few words */ label?: string | undefined; right?: ReactNode; onPress?: (() => void) | undefined }) {
  const color = useColor(), { one, icon } = KINDS[said.kind], known = said.text;
  const inside = (
    <View testID="said" style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 10, paddingLeft: 14, paddingRight: right ? 4 : 14, borderRadius: 20, backgroundColor: color.accentTint }}>
      <View style={{ paddingTop: 1 }}><Icon name={icon} tone={color.accent} /></View>
      <View style={{ flex: 1 }}>
        {!!label && <T as="small" tone={color.soft}>{label}</T>}
        <T as="smallStrong" name>{known ? known.name : said.key === OWN ? "In your own words" : said.key ? `This ${one} is not on this phone yet` : "Not chosen yet"}</T>
        {known && <Source author={known.author} ref_={known.ref} />}
        <Text numberOfLines={2} style={[script(known || /\p{Script=Arabic}/u.test(said.words) ? "ar" : "en", 20), { color: color.ink }]}>{known?.text ?? said.words}</Text>
      </View>
      {right ?? (onPress && <View style={{ alignSelf: "center" }}><Icon name="next" size={18} /></View>)}
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" accessibilityHint="Shows all notes on it" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>{inside}</Pressable> : inside;
}
/** Who wrote the book, and the page: each by itself, as Arabic and our letters run against each other in one line. */
export function Source({ author, ref_ }: { author: string | null; ref_: string | null }) {
  const color = useColor();
  return author || ref_ ? <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 10 }}>{!!author && <T as="small" name tone={color.soft}>{author}</T>}{!!ref_ && <T as="small" tone={color.soft}>{ref_}</T>}</View> : null;
}
/** What stands over it under a note. */
export const saidBy = (said: Said, teachers: string[]) => (isAlone(teachers) ? `This note is about this ${KINDS[said.kind].one}` : `The teacher mentioned this ${KINDS[said.kind].one}`);

interface MentionedProps { note: Note; /** Of the book it was written in */ book: string | undefined; onPlace?: (() => void) | undefined; /** In place of its words, where they can be changed */ children?: ReactNode }
/** A note that stands on a text because it was mentioned elsewhere: first why it is here, with the place it was written at, then what it says. */
export function MentionedNote({ note, book, onPlace, children }: MentionedProps) {
  const color = useColor(), { heading, quote } = note.mentionedAt!, one = KINDS[note.said!.kind].one, arabic = (text: string) => /\p{Script=Arabic}/u.test(text);
  const place = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8, marginBottom: 12, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20, backgroundColor: color.button }}>
      <Slip book={note.bookId} />
      <View style={{ flex: 1 }}>
        <T as="small" name tone={color.soft}>{book ?? AWAY}</T>
        {!!heading && <Text numberOfLines={1} style={[script(arabic(heading) ? "ar" : "en", arabic(heading) ? 19 : 15), { color: color.ink, textAlign: "left" }]}>{heading}</Text>}
        {!!quote && <Text numberOfLines={1} style={[script(arabic(quote) ? "ar" : "en", arabic(quote) ? 19 : 15), { color: color.accent, textAlign: "left" }]}>{quote}</Text>}
      </View>
      {onPlace && <Icon name="next" size={18} />}
    </View>
  );
  return (
    <View testID="mentioned">
      <T as="strong">{isAlone(note.teachers) ? `You wrote about this ${one} while studying` : `Your teacher mentioned this ${one} while explaining`}</T>
      {onPlace ? <Pressable accessibilityRole="button" accessibilityLabel={`See the place in ${book ?? "the book"}`} onPress={onPlace} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>{place}</Pressable> : place}
      {children ?? <>{!!note.body && <T>{note.body}</T>}<NoteMeta note={note} /></>}
    </View>
  );
}
