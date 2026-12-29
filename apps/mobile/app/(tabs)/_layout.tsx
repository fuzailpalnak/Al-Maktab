import { Tabs } from "expo-router/js-tabs";
import { TabBar } from "../../src/ui/tab-bar.tsx";
import { color } from "../../src/ui/theme.ts";

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, animation: "fade", sceneStyle: { backgroundColor: color.paper } }}>
      <Tabs.Screen name="index" /><Tabs.Screen name="notes" /><Tabs.Screen name="revise" /><Tabs.Screen name="search" />
    </Tabs>
  );
}
