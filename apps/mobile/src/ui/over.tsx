import { useEffect, type ReactNode } from "react";
import { BackHandler, Platform, Pressable, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Animated, { FadeIn } from "react-native-reanimated";

/**
 * A panel from the bottom over everything, the bar with the places too. A tap beside it, or the phone's back button, closes it.
 * `clear` leaves what is behind it in full light, when that is what the panel changes.
 */
export function Over({ onClose, clear, children }: { onClose: () => void; clear?: boolean; children: ReactNode }) {
  useEffect(() => {
    if (Platform.OS === "web") return; // a browser has no such button
    const back = BackHandler.addEventListener("hardwareBackPress", () => { onClose(); return true; });
    return () => back.remove();
  }, [onClose]);
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      <Animated.View entering={FadeIn.duration(220)} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: clear ? "transparent" : "rgba(28,24,21,0.36)" }}>
        <Pressable accessibilityRole="button" accessibilityLabel={clear ? "Close" : "Not now"} style={{ flex: 1 }} onPress={onClose} />
      </Animated.View>
      <KeyboardAvoidingView behavior="padding" pointerEvents="box-none" style={{ flex: 1, justifyContent: "flex-end", alignItems: "center" }}>
        <View style={{ width: "100%", maxWidth: 640 }}>{children}</View>
      </KeyboardAvoidingView>
    </View>
  );
}
