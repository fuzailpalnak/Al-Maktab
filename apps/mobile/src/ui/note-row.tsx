import { useState } from "react";
import { TextInput, View } from "react-native";
import { useStore } from "../data/use.tsx";
import type { Note } from "../study/model.ts";
import { initial, month } from "../study/names.ts";
import { Button, IconButton, Star, T } from "./parts.tsx";
import { color, type } from "./theme.ts";

/** A note as it was written. It can only be read until the pencil is pressed. */
export function NoteRow({ note, elsewhere, onDeleted }: { note: Note; /** The other book it was written in */ elsewhere?: string; onDeleted: (id: string) => void }) {
  const store = useStore();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <View style={{ flexDirection: "row", gap: 12, paddingVertical: 8 }}>
      <Star size={32}>{initial(note.professor)}</Star>
      <View style={{ flex: 1 }}>
        <T as="small" tone={color.soft}>{note.professor}, {month(note.startedAt)}{elsewhere ? `, in ${elsewhere}` : ""}</T>
        {draft === null ? (
          <View style={{ flexDirection: "row", gap: 4 }}>
            <T style={{ flex: 1 }} selectable>{note.body}</T>
            <IconButton icon="edit" label="Edit note" tone={color.soft} fill="transparent" style={{ marginTop: -10, marginRight: -12 }} onPress={() => setDraft(note.body)} />
          </View>
        ) : (
          <View>
            <TextInput multiline autoFocus value={draft} onChangeText={setDraft} accessibilityLabel="Edit note" textAlignVertical="top"
              style={[type.body, { color: color.ink, backgroundColor: color.sunk, borderRadius: 16, padding: 12, minHeight: 96, marginTop: 4 }]} />
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Button look="bare" onPress={() => { if (draft.trim()) { void store.editNote(note.id, draft.trim()); setDraft(null); } }}>Save</Button>
              <Button look="bare" onPress={() => setDraft(null)}>Cancel</Button>
              <Button look="bare" onPress={() => { void store.setDeleted(note.id, true); onDeleted(note.id); }}>Delete</Button>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}
export function Undo({ id, onDone }: { id: string | null; onDone: () => void }) {
  const store = useStore();
  if (!id) return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, backgroundColor: color.sunk }}>
      <T as="small">Note deleted</T>
      <Button look="bare" onPress={() => { void store.setDeleted(id, false); onDone(); }}>Undo</Button>
    </View>
  );
}
