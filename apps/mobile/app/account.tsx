import { Redirect, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSync } from "../src/data/backup.tsx";
import { useSignIn } from "../src/data/sign-in.ts";
import { useStored } from "../src/data/use.tsx";
import { count, day } from "../src/study/names.ts";
import { GoogleButton } from "../src/ui/google-button.tsx";
import { Loading } from "../src/ui/loading.tsx";
import { Button, Header, Icon, Star, T, type IconName } from "../src/ui/parts.tsx";
import { Screen } from "../src/ui/screen.tsx";
import { color } from "../src/ui/theme.ts";

/** Whose app this is and where the notes are kept. Signing in for the first time is `sign-in.tsx`. */
export default function Account() {
  const { opened, owner } = useSync();
  if (!opened) return <Screen wash="plain"><Loading /></Screen>;
  return owner ? <Page /> : <Redirect href="/sign-in" />;
}
function Page() {
  const router = useRouter(), insets = useSafeAreaInsets();
  const { sync, owner, session, busy, error, at } = useSync();
  const waiting = useStored(() => sync.waiting(), [at]), notes = useStored(() => sync.notes(), [at]) ?? 0;
  const books = useStored(async (s) => (await s.shelf()).filter((b) => b.notes).length, []) ?? 0;
  const [deleting, setDeleting] = useState(false), [working, setWorking] = useState(false), [failed, setFailed] = useState("");
  const signIn = useSignIn(), problem = failed || signIn.problem, cloud = !!session?.cloud;
  useEffect(() => { void sync.follow(true); }, [sync]);
  const attempt = async (task: () => Promise<unknown>) => {
    setWorking(true); setFailed("");
    try { await task(); setDeleting(false); } catch (e) { setFailed((e as Error).message); }
    setWorking(false);
  };
  const safe = cloud && !busy && !waiting && !error && !!at, all = notes ? count(notes, "note") : "No notes yet";
  const when = at ? `${day(at) === day(Date.now()) ? "today" : day(at)} at ${new Date(at).toTimeString().slice(0, 5)}` : "";
  const [icon, title, sub]: [IconName, string, string] = !cloud ? ["phone", "On this phone only", notes ? `${all} in ${count(books, "book")}` : all]
    : safe ? ["check", "Backed up", notes ? `${all}, ${when}` : all]
      : ["cloud", busy ? "Backing up…" : "Not all backed up", waiting ? `${count(waiting, "note")} waiting` : all];
  return (
    <Screen wash="plain">
      <Header />
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingBottom: 8 }}>
        <T as="hero" accessibilityRole="header">Your account</T>
        {!!owner?.email && <T tone={color.soft} style={{ paddingTop: 4 }}>{session?.email ?? owner.email}</T>}
        <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 16, marginTop: 28, marginBottom: 24, padding: 20, borderRadius: 24, backgroundColor: color.card, boxShadow: "0 12px 32px rgba(90,40,24,0.08)" }}>
          <Star size={56} fill={safe ? color.accent : color.accentTint}><Icon name={icon} size={24} tone={safe ? color.onAccent : color.accent} /></Star>
          <View style={{ flex: 1, gap: 2 }}><T as="strong">{title}</T><T tone={color.soft}>{sub}</T></View>
        </View>
        {cloud ? <>
          {!!error && <T tone={color.accent} style={{ paddingBottom: 12 }}>{error}</T>}
          <T tone={color.soft} style={{ paddingBottom: 24 }}>Sign in on another phone with this Google account, and your books and notes are there.</T>
          <Button look="main" big busy={busy} onPress={() => void sync.run()}>{busy ? "Backing up…" : "Back up now"}</Button>
        </> : session ? <T tone={color.soft}>If you lose this phone or remove the app, these notes are gone. A paid plan with backup will follow, and the app will tell you.</T>
          : <>
            <T tone={color.soft} style={{ paddingBottom: 24 }}>{owner?.email ? "You are signed out. Your notes are still here; sign in with the same account to go on." : "You have not signed in yet."}</T>
            <GoogleButton framed onPress={signIn.press} busy={signIn.working} />
          </>}
        {session && (cloud || !notes) && <Button style={{ marginTop: cloud ? 12 : 24 }} disabled={busy && !working} busy={working && !deleting} onPress={() => void attempt(() => sync.signOut())}>{working && !deleting ? "Signing out…" : "Sign out"}</Button>}
        {cloud && <T as="small" tone={color.soft} style={{ paddingTop: 8 }}>Signing out takes your notes off this phone. They come back when you sign in.</T>}
        {!!problem && <T tone={color.accent} accessibilityLiveRegion="polite" style={{ paddingTop: 16 }}>{problem}</T>}
        <View style={{ flex: 1, minHeight: 32 }} />
        {session && (deleting ? <View style={{ gap: 12 }}>
          <T>{cloud ? "This deletes your account and its backup for good. The notes on this phone stay." : "This deletes your account for good. The notes on this phone stay."}</T>
          <Button look="main" busy={working} onPress={() => void attempt(() => sync.deleteAccount())}>Delete my account</Button>
          <Button look="bare" onPress={() => setDeleting(false)}>Keep it</Button>
        </View> : <Button look="bare" style={{ alignSelf: "flex-start", marginLeft: -8 }} onPress={() => setDeleting(true)}>Delete my account</Button>)}
      </ScrollView>
      <Pressable accessibilityRole="button" onPress={() => router.push("/welcome")} style={{ flexDirection: "row", alignItems: "center", minHeight: 64, marginHorizontal: 24, marginBottom: insets.bottom, borderTopWidth: 1, borderTopColor: color.line }}>
        <T as="strong" style={{ flex: 1 }}>How to take notes</T><Icon name="next" />
      </Pressable>
    </Screen>
  );
}
