import { useState } from "react";
import { TextInput, View } from "react-native";
import { useStored } from "../data/use.tsx";
import { ALONE } from "../study/names.ts";
import { Button, inputStyle } from "./parts.tsx";
import { useColor } from "./theme.ts";

/** Whose lesson it is: a name known already is one press, a new one is typed. */
export function AskProfessor({ without = [], onChoose }: { /** Names that are offered elsewhere on the page */ without?: string[]; onChoose: (professor: string) => void }) {
  const color = useColor(), known = useStored((s) => s.professors(), []), [name, setName] = useState("");
  const names = known?.filter((p) => p !== ALONE && !without.includes(p)) ?? [], go = () => { if (name.trim()) onChoose(name); };
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {names.map((p) => <Button key={p} look="tint" onPress={() => onChoose(p)}>{p}</Button>)}
        {!without.includes(ALONE) && <Button onPress={() => onChoose(ALONE)}>{ALONE}</Button>}
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput style={[inputStyle, { flex: 1, minWidth: 0, color: color.ink, backgroundColor: color.sunk }]} placeholder={names.length || without.length ? "Another professor" : "Professor's name"} placeholderTextColor={color.soft}
          value={name} onChangeText={setName} accessibilityLabel="Professor's name" returnKeyType="go" onSubmitEditing={go} />
        <Button look="main" big disabled={!name.trim()} onPress={go}>Start</Button>
      </View>
    </View>
  );
}
