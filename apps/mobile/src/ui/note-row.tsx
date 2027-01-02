import { useRouter } from "expo-router";
import { useState } from "react";
import { TextInput, View } from "react-native";
import { useStore } from "../data/use.tsx";
import type { Note } from "../study/model.ts";
import { isChosen } from "../study/said.ts";
import { NoteMeta } from "./note-meta.tsx";
import { SaidCard, saidBy } from "./said-card.tsx";
import { Button, IconButton, T } from "./parts.tsx";
import { type, useColor } from "./theme.ts";
import { touch } from "./touch.ts";

/** How far the keyboard stays below the field while a note is changed, so that Save is always in sight. */
export const UNDER_FIELD = 72;
/** A note as it was written. It can only be read until the pencil is pressed. */
export function NoteRow({ note, onDeleted }: { note: Note; onDeleted: (id: string) => void }) {
  const store = useStore(), color = useColor(), router = useRouter(), { said } = note;
  const [draft, setDraft] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const save = () => { const body = draft?.trim() ?? ""; if (!body && !said) return; setBusy(true); void store.editNote(note.id, body).then(() => { touch.kept(); setDraft(null); }).finally(() => setBusy(false)); };
  return (
    <View style={{ paddingVertical: 8 }}>
      {said && !note.mentionedAt && <View style={{ paddingBottom: 10 }}><SaidCard said={said} label={saidBy(said, note.teachers)} onPress={isChosen(said) ? () => router.push(`/text/${encodeURIComponent(said.key!)}`) : said.key ? undefined : () => router.push(`/choose/${note.id}`)} /></View>}
      {draft === null ? (
        <View style={{ flexDirection: "row", gap: 4 }}>
          <T style={{ flex: 1, paddingTop: 4 }} selectable {...(!note.body && { tone: color.soft })}>{note.body || "Nothing written about it yet."}</T>
          <IconButton icon="edit" label="Edit note" tone={color.soft} fill="transparent" style={{ marginTop: -6, marginRight: -12, marginBottom: -10 }} onPress={() => setDraft(note.body)} />
        </View>
      ) : (
        <View>
          <TextInput multiline autoFocus value={draft} onChangeText={setDraft} accessibilityLabel="Edit note" textAlignVertical="top"
            style={[type.body, { color: color.ink, backgroundColor: color.sunk, borderRadius: 16, padding: 12, minHeight: 96, marginTop: 4 }]} />
          <View style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 8 }}>
            <Button look="tint" busy={busy} disabled={!draft.trim() && !said} onPress={save}>Save</Button>
            <Button look="bare" onPress={() => setDraft(null)}>Cancel</Button>
            <Button look="bare" onPress={() => { touch.gone(); void store.setDeleted(note.id, true); onDeleted(note.id); }}>Delete</Button>
          </View>
        </View>
      )}
      <NoteMeta note={note} />
    </View>
  );
}
export function Undo({ id, onDone }: { id: string; onDone: () => void }) {
  const store = useStore(), color = useColor();
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 }}>
      <T as="small">Note deleted</T>
      <Button look="bare" tone={color.accent} onPress={() => { void store.setDeleted(id, false); onDone(); }}>Undo</Button>
    </View>
  );
}
