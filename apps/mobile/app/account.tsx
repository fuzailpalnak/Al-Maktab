import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSync } from "../src/data/backup.tsx";
import { useStored } from "../src/data/use.tsx";
import { useEnter } from "../src/data/welcome.ts";
import { count, day } from "../src/study/names.ts";
import { Button, Header, Icon, inputStyle, Star, T } from "../src/ui/parts.tsx";
import { Screen } from "../src/ui/screen.tsx";
import { color } from "../src/ui/theme.ts";

/** Backup is a choice: the app works in full without an account. */
export default function Account() {
  const router = useRouter(), enterApp = useEnter(), insets = useSafeAreaInsets();
  const first = useStored(async (s) => !(await s.recall("welcomed")) && !(await s.shelf()).length, []);
  const { sync, session, busy, error, at } = useSync();
  const waiting = useStored(() => sync.waiting(), [at]);
  const [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [isNew, setNew] = useState(!useLocalSearchParams<{ in?: string }>().in), [deleting, setDeleting] = useState(false);
  const [working, setWorking] = useState(false), [problem, setProblem] = useState("");
  const attempt = async (task: () => Promise<void>) => {
    setWorking(true); setProblem("");
    try { await task(); setPassword(""); setDeleting(false); } catch (e) { setProblem((e as Error).message); }
    setWorking(false);
  };
  const safe = !!session && !busy && !waiting && !error && !!at;
  const ready = /^[^\s@]+@[^\s@]+$/.test(email.trim()) && password.length >= 8;
  const enter = () => { if (ready && !working) void attempt(async () => { await sync.signIn({ email: email.trim(), password }, isNew); if (first) await enterApp(false); }); };
  const secret = (
    <TextInput style={inputStyle} value={password} onChangeText={setPassword} accessibilityLabel="Password"
      secureTextEntry autoCapitalize="none" autoComplete={isNew && !session ? "new-password" : "current-password"} onSubmitEditing={session ? undefined : enter} />
  );
  return (
    <Screen wash="plain">
      <Header />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24, gap: 14 }} keyboardShouldPersistTaps="handled">
          {safe && <Star size={72} fill={color.accent}><Icon name="check" size={30} tone={color.onAccent} /></Star>}
          <T as="hero" accessibilityRole="header">{safe ? "Your notes are safe" : session ? "Your backup" : isNew ? "Keep your notes safe" : "Welcome back"}</T>
          {session ? <>
            <T as="strong">{session.email}</T>
            <T tone={color.soft}>{busy ? "Backing up…" : waiting ? `${count(waiting, "note")} waiting to be backed up.` : at ? `All your notes are backed up. Last time: ${day(at)}, ${new Date(at).toTimeString().slice(0, 5)}.` : "Not backed up yet."}</T>
            {!!error && <T tone={color.accent}>{error}</T>}
            <Button look="main" big busy={busy} onPress={() => void sync.run()}>{busy ? "Backing up…" : "Back up now"}</Button>
            <Button disabled={busy && !working} busy={working && !deleting} onPress={() => void attempt(() => sync.signOut())}>{working && !deleting ? "Signing out…" : "Sign out"}</Button>
            <T as="small" tone={color.soft}>Signing out takes your notes off this phone. They come back when you sign in.</T>
            <View style={{ height: 24 }} />
            {deleting ? <>
              <T>This deletes your account and its backup for good. The notes on this phone stay. Enter your password to go on.</T>
              <T as="smallStrong">Password</T>
              {secret}
              <Button look="main" disabled={password.length < 8} busy={working} onPress={() => void attempt(() => sync.deleteAccount(password))}>Delete my account</Button>
              <Button look="bare" onPress={() => { setDeleting(false); setPassword(""); }}>Keep it</Button>
            </> : <Button look="bare" style={{ alignSelf: "flex-start" }} onPress={() => setDeleting(true)}>Delete my account</Button>}
          </> : <>
            <T tone={color.soft} style={{ paddingBottom: 12 }}>{!isNew ? "Sign in and your books and notes return to this phone." : waiting ? `${count(waiting, "note")} ${waiting === 1 ? "is" : "are"} only on this phone. With an account they are backed up, and you can study them on another phone too.` : "With an account your notes are backed up, and you can study them on another phone too."}</T>
            {!!error && <T tone={color.accent}>{error}</T>}
            <T as="smallStrong">Email</T>
            <TextInput style={[inputStyle, { marginTop: -8 }]} value={email} onChangeText={setEmail} accessibilityLabel="Email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" autoCorrect={false} />
            <T as="smallStrong">Password, 8 characters or more</T>
            <View style={{ marginTop: -8 }}>{secret}</View>
            <Button look="main" big disabled={!ready} busy={working} onPress={enter}>{working ? (isNew ? "Creating your account…" : "Getting your notes…") : isNew ? "Create account" : "Sign in"}</Button>
            <Button look="bare" onPress={() => { setNew(!isNew); setProblem(""); }}>{isNew ? "I already have an account" : "Create a new account"}</Button>
          </>}
          {!!problem && <T tone={color.accent} accessibilityLiveRegion="polite">{problem}</T>}
        </ScrollView>
        {!first && <Pressable accessibilityRole="button" onPress={() => router.push("/welcome")} style={{ flexDirection: "row", alignItems: "center", minHeight: 64, marginHorizontal: 24, marginBottom: insets.bottom, borderTopWidth: 1, borderTopColor: color.line }}>
          <T as="strong" style={{ flex: 1 }}>How to take notes</T><Icon name="next" />
        </Pressable>}
      </KeyboardAvoidingView>
    </Screen>
  );
}
