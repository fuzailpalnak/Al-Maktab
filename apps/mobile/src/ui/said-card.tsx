import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { Note, SaidHere } from "../study/model.ts";
import { AWAY, isAlone } from "../study/names.ts";
import { KINDS, OWN, type Said } from "../study/said.ts";
import { Icon, T } from "./parts.tsx";
import { NoteMeta } from "./note-meta.tsx";
import { Reference } from "./reference.tsx";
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

interface MentionedProps { note: Note; /** Of the book it was written in */ book: string | undefined; /** The place can be opened */ open?: boolean; /** As in `Reference` */ said?: boolean; /** In place of its words, where they can be changed */ children?: ReactNode }
/** A note that stands on a text because it was mentioned elsewhere: first why it is here, with the place it was written at, then what it says. */
export function MentionedNote({ note, book, open, said, children }: MentionedProps) {
  const { heading, quote } = note.mentionedAt!, one = KINDS[note.said!.kind].one;
  return (
    <View testID="mentioned">
      <Reference note={note} book={book ?? AWAY} text={heading} quote={quote} {...(open && { open })} {...(said && { said })} why={isAlone(note.teachers) ? `You wrote about this ${one} while studying another text, in` : `Your teacher mentioned this ${one} while explaining another text, in`}>
        {children ?? <>{!!note.body && <T style={{ paddingTop: 12 }}>{note.body}</T>}<NoteMeta note={note} /></>}
      </Reference>
    </View>
  );
}
