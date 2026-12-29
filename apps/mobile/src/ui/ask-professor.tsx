import { useEffect, useRef, useState, type ComponentRef } from "react";
import { TextInput, View } from "react-native";
import { Button, inputStyle } from "./parts.tsx";
import { useColor } from "./theme.ts";

/** Under whom a book is studied: a name to type, and nothing suggested. */
export function AskProfessor({ another, focus, onChoose }: { /** There is one already */ another?: boolean; /** Open the keyboard at once */ focus?: boolean; onChoose: (professor: string) => Promise<void> }) {
  const color = useColor(), [name, setName] = useState(""), [busy, setBusy] = useState(false);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  // once it has come up: while it moves, the field that was typed in before keeps the keyboard
  useEffect(() => { if (!focus) return; const t = setTimeout(() => field.current?.focus(), 350); return () => clearTimeout(t); }, [focus]);
  const go = () => { if (!name.trim() || busy) return; setBusy(true); void onChoose(name).finally(() => setBusy(false)); };
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <TextInput ref={field} style={[inputStyle, { flex: 1, minWidth: 0, color: color.ink, backgroundColor: color.sunk }]} placeholder={another ? "Someone else" : "Name of your teacher"} placeholderTextColor={color.soft}
        value={name} onChangeText={setName} accessibilityLabel="I am studying this book under" autoCapitalize="words" autoCorrect={false} returnKeyType="go" onSubmitEditing={go} />
      <Button look="main" big disabled={!name.trim()} busy={busy} onPress={go}>Start</Button>
    </View>
  );
}
