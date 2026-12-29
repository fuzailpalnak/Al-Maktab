import { useState } from "react";
import { TextInput, View } from "react-native";
import { useStore } from "../data/use.tsx";
import type { Note } from "../study/model.ts";
import { initial } from "../study/names.ts";
import { NoteMeta } from "./note-meta.tsx";
import { Button, IconButton, Star, T } from "./parts.tsx";
import { type, useColor } from "./theme.ts";

/** A note as it was written. It can only be read until the pencil is pressed. */
export function NoteRow({ note, book, onDeleted }: { note: Note; /** Name of the one it was written in */ book: string; onDeleted: (id: string) => void }) {
  const store = useStore(), color = useColor();
  const [draft, setDraft] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const save = () => { const body = draft?.trim(); if (!body) return; setBusy(true); void store.editNote(note.id, body).then(() => setDraft(null)).finally(() => setBusy(false)); };
  return (
    <View style={{ flexDirection: "row", gap: 12, paddingVertical: 8 }}>
      <Star size={32}>{initial(note.professor)}</Star>
      <View style={{ flex: 1 }}>
        {draft === null ? (
          <View style={{ flexDirection: "row", gap: 4 }}>
            <T style={{ flex: 1, paddingTop: 4 }} selectable>{note.body}</T>
            <IconButton icon="edit" label="Edit note" tone={color.soft} fill="transparent" style={{ marginTop: -6, marginRight: -12, marginBottom: -10 }} onPress={() => setDraft(note.body)} />
          </View>
        ) : (
          <View>
            <TextInput multiline autoFocus value={draft} onChangeText={setDraft} accessibilityLabel="Edit note" textAlignVertical="top"
              style={[type.body, { color: color.ink, backgroundColor: color.sunk, borderRadius: 16, padding: 12, minHeight: 96, marginTop: 4 }]} />
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Button look="bare" busy={busy} onPress={save}>Save</Button>
              <Button look="bare" onPress={() => setDraft(null)}>Cancel</Button>
              <Button look="bare" onPress={() => { void store.setDeleted(note.id, true); onDeleted(note.id); }}>Delete</Button>
            </View>
          </View>
        )}
        <NoteMeta note={note} book={book} />
      </View>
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
