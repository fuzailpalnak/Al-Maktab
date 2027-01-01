import { Amiri_400Regular } from "@expo-google-fonts/amiri/400Regular";
import { CormorantGaramond_600SemiBold } from "@expo-google-fonts/cormorant-garamond/600SemiBold";
import { Figtree_400Regular } from "@expo-google-fonts/figtree/400Regular";
import { Figtree_600SemiBold } from "@expo-google-fonts/figtree/600SemiBold";
import { NotoNastaliqUrdu_400Regular } from "@expo-google-fonts/noto-nastaliq-urdu/400Regular";
import { NotoNastaliqUrdu_700Bold } from "@expo-google-fonts/noto-nastaliq-urdu/700Bold";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { makeSync, SyncContext, useBackup } from "../src/data/backup.tsx";
import { fromShamela } from "../src/data/api.ts";
import { keepLinking } from "../src/data/linking.ts";
import { openStore } from "../src/data/open.ts";
import { Shamela } from "../src/data/shamela.ts";
import type { Store } from "../src/data/store.ts";
import { ShamelaContext, StoreContext } from "../src/data/use.tsx";
import { T } from "../src/ui/parts.tsx";
import { AsksToRemove } from "../src/ui/remove-book.tsx";
import { AsksToStudy } from "../src/ui/study-book.tsx";
import { AsksTeacher } from "../src/ui/take-notes.tsx";
import { Teachers } from "../src/ui/teachers.tsx";
import { Splash, SplashGone } from "../src/ui/splash.tsx";
import { color } from "../src/ui/theme.ts";

void SplashScreen.preventAutoHideAsync();

export default function Layout() {
  const [store, setStore] = useState<Store>();
  const [failed, setFailed] = useState(false), [gone, setGone] = useState(false);
  const [fonts, fontError] = useFonts({ Amiri_400Regular, CormorantGaramond_600SemiBold, Figtree_400Regular, Figtree_600SemiBold, NotoNastaliqUrdu_400Regular, NotoNastaliqUrdu_700Bold });
  useEffect(() => { openStore().then(setStore, (e: unknown) => { console.error(e); setFailed(true); }); }, []);
  const sync = useMemo(() => store && makeSync(store), [store]);
  const shamela = useMemo(() => store && new Shamela(store, fromShamela), [store]);
  useBackup(store, sync, shamela);
  useEffect(() => (store ? keepLinking(store) : undefined), [store]);
  const ready = (!!store && (fonts || !!fontError)) || failed;
  // the app's own splash carries on from the phone's as soon as its letters can be drawn
  useEffect(() => { if (fonts || fontError || failed) void SplashScreen.hideAsync(); }, [fonts, fontError, failed]);
  if (!fonts && !fontError && !failed) return null;
  if (!ready) return <Splash ready={false} />;
  if (!store || !sync || !shamela) return <View style={{ flex: 1, justifyContent: "center", padding: 32 }}><T>Your notes couldn't be opened. Close the app and open it again; nothing has been deleted.</T></View>;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: color.paper }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <SplashGone value={gone}><StoreContext value={store}>
            <SyncContext value={sync}><ShamelaContext value={shamela}>
              <StatusBar style="dark" />
              <Teachers><AsksTeacher><AsksToStudy><AsksToRemove>
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.paper }, animation: "slide_from_right" }}>
                <Stack.Screen name="(tabs)" options={{ animation: "fade" }} />
                <Stack.Screen name="sign-in" options={{ animation: "fade", gestureEnabled: false }} />
                <Stack.Screen name="welcome" options={{ animation: "fade" }} />
                {/* a book does not come from a side: the shelf gives way to its page, which settles by itself (Settle) */}
                <Stack.Screen name="read/[id]" options={{ animation: "fade", animationDuration: 260 }} />
                <Stack.Screen name="study/[id]" options={{ animation: "fade", animationDuration: 260 }} />
                <Stack.Screen name="revise/[id]" options={{ animation: "slide_from_bottom" }} />
              </Stack>
              </AsksToRemove></AsksToStudy></AsksTeacher></Teachers>
            </ShamelaContext></SyncContext>
          </StoreContext></SplashGone>
        </KeyboardProvider>
      </SafeAreaProvider>
      <Splash ready onGone={() => setGone(true)} />
    </GestureHandlerRootView>
  );
}
