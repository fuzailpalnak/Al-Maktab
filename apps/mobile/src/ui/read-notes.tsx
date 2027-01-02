import { View } from "react-native";
import { useRouter } from "expo-router";
import { byPlace, historyOf, mentionsIn, type Note, type Row } from "../study/model.ts";
import { isChosen } from "../study/said.ts";
import { AWAY, nounOf } from "../study/names.ts";
import { NoteLine } from "./note-line.tsx";
import { NoteMeta } from "./note-meta.tsx";
import { T } from "./parts.tsx";
import { Reference } from "./reference.tsx";
import { MentionedNote, SaidCard, saidBy } from "./said-card.tsx";
import { useColor } from "./theme.ts";

/** Notes on one text, only to be read: those on the same words together, under these words. */
export function ReadNotes({ notes, row, names, open }: { notes: Note[]; row: Row; /** Of the books, for notes that only mention this text */ names?: Map<number, string> | undefined; /** Where these were written can be opened */ open?: boolean }) {
  const color = useColor(), router = useRouter();
  return <>{historyOf(notes, row.words, null).flatMap((g) => g.notes.map((n, i) => (
    <View key={n.id} style={{ paddingTop: 16 }}>
      {!i && !g.quote && <T as="smallStrong" tone={color.accent}>{`On the whole ${nounOf(row.unit)}`}</T>}
      <NoteLine body={n.body} quote={i ? "" : g.quote} lang={row.lang}
        over={n.said && <SaidCard said={n.said} label={saidBy(n.said, n.teachers)} {...(isChosen(n.said) && { onPress: () => router.push(`/text/${encodeURIComponent(n.said!.key!)}`) })} />}><NoteMeta note={n} /></NoteLine>
    </View>
  )))}{mentionsIn(notes).map((n) => <View key={`${n.id}m`} style={{ paddingTop: 16 }}><MentionedNote note={n} book={names?.get(n.bookId)} {...(open && { open })} /></View>)}</>;
}
/** The books that notes were written in, the one noted in last first. */
export function booksOf(notes: Note[]): number[] {
  return [...new Set([...notes].sort((a, b) => b.createdAt - a.createdAt).map((n) => n.bookId))];
}
interface ElsewhereProps { /** Written in other books, or under another title of this one */ notes: Note[]; row: Row; /** The book in hand */ bookId: number; names: Map<number, string> | undefined; open?: boolean; /** As in `Reference` */ said?: boolean }
/** Notes on the same text from somewhere else, each place as one reference, only to be read. */
export function Elsewhere({ notes, row, bookId, names, open, said }: ElsewhereProps) {
  const noun = nounOf(row.unit);
  return <View style={{ gap: 12 }}>{byPlace(notes).map((some) => {
    const [first] = some, here = first!.bookId === bookId;
    return (
      <Reference key={first!.id} note={first!} book={here ? null : names?.get(first!.bookId) ?? AWAY} {...(open && !here && { open })} {...(said && { said })}
        why={`You took ${some.length > 1 ? "these notes" : "this note"} on the same ${noun} ${here ? "in another section of this book" : "in another book"}`}><ReadNotes notes={some} row={row} /></Reference>
    );
  })}</View>;
}
