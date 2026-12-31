import { ActivityIndicator, TextInput, View } from "react-native";
import { Icon, IconButton, inputStyle } from "./parts.tsx";
import { color } from "./theme.ts";

/** Where notes are searched. `busy` until the list fits what was typed. */
export function SearchField({ typed, busy, onType }: { typed: string; busy: boolean; onType: (typed: string) => void }) {
  return (
    <View style={{ marginHorizontal: 20, marginBottom: 8, justifyContent: "center" }}>
      <TextInput style={[inputStyle, { paddingLeft: 48, paddingRight: 52, backgroundColor: color.card, boxShadow: "0 8px 24px rgba(90,40,24,0.1)" }]} value={typed} onChangeText={onType} placeholder="Search my notes" placeholderTextColor={color.soft} accessibilityLabel="Search my notes" autoCorrect={false} returnKeyType="search" />
      <View style={{ position: "absolute", left: 18, pointerEvents: "none" }}>{busy ? <ActivityIndicator size="small" color={color.accent} /> : <Icon name="search" />}</View>
      {!!typed && <IconButton icon="close" label="Clear" fill="transparent" tone={color.soft} style={{ position: "absolute", right: 6 }} onPress={() => onType("")} />}
    </View>
  );
}
