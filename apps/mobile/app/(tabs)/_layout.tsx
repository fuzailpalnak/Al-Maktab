import { Tabs } from "expo-router/js-tabs";
import { Redirect } from "expo-router";
import { useSync } from "../../src/data/backup.tsx";
import { Loading } from "../../src/ui/loading.tsx";
import { Screen } from "../../src/ui/screen.tsx";
import { TabBar } from "../../src/ui/tab-bar.tsx";
import { color } from "../../src/ui/theme.ts";

export default function TabsLayout() {
  const { opened, owner } = useSync();
  if (!opened) return <Screen wash="pattern"><Loading /></Screen>;
  if (!owner) return <Redirect href="/sign-in" />; // everyone signs in once; after that nothing here needs internet
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, animation: "fade", sceneStyle: { backgroundColor: color.paper } }}>
      <Tabs.Screen name="index" /><Tabs.Screen name="notes" /><Tabs.Screen name="revise" /><Tabs.Screen name="search" />
    </Tabs>
  );
}
