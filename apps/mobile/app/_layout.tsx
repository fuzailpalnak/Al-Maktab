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
import { openStore } from "../src/data/open.ts";
import type { Store } from "../src/data/store.ts";
import { StoreContext } from "../src/data/use.tsx";
import { T } from "../src/ui/parts.tsx";
import { color } from "../src/ui/theme.ts";

void SplashScreen.preventAutoHideAsync();

export default function Layout() {
  const [store, setStore] = useState<Store>();
  const [failed, setFailed] = useState(false);
  const [fonts, fontError] = useFonts({ Amiri_400Regular, CormorantGaramond_600SemiBold, Figtree_400Regular, Figtree_600SemiBold, NotoNastaliqUrdu_400Regular, NotoNastaliqUrdu_700Bold });
  useEffect(() => { openStore().then(setStore, (e: unknown) => { console.error(e); setFailed(true); }); }, []);
  const sync = useMemo(() => store && makeSync(store), [store]);
  useBackup(store, sync);
  const ready = (!!store && (fonts || !!fontError)) || failed;
  useEffect(() => { if (ready) void SplashScreen.hideAsync(); }, [ready]);
  if (!ready) return null;
  if (!store || !sync) return <View style={{ flex: 1, justifyContent: "center", padding: 32 }}><T>Your notes couldn't be opened. Close the app and open it again; nothing has been deleted.</T></View>;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: color.paper }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <StoreContext value={store}>
            <SyncContext value={sync}>
              <StatusBar style="dark" />
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.paper } }} />
            </SyncContext>
          </StoreContext>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
