import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { T } from "./parts.tsx";
import { touch } from "./touch.ts";
import { useColor } from "./theme.ts";

/** One of two, within reach of the thumb. */
export function Segment({ labels, second, onChange }: { labels: readonly [string, string]; /** The second is the chosen one */ second: boolean; onChange: (second: boolean) => void }) {
  const color = useColor(), [width, setWidth] = useState(0), at = useSharedValue(second ? 1 : 0);
  useEffect(() => { at.set(withTiming(second ? 1 : 0, { duration: 260 })); }, [at, second]);
  const thumb = useAnimatedStyle(() => ({ width: width / 2, transform: [{ translateX: (width / 2) * at.get() }] }), [width]);
  return (
    <View style={{ padding: 4, borderRadius: 28, backgroundColor: color.button }}>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: "row" }}>
        <Animated.View style={[{ position: "absolute", top: 0, bottom: 0, left: 0, borderRadius: 24, backgroundColor: color.thumb, boxShadow: "0 2px 8px rgba(60,30,20,0.12)" }, thumb]} />
        {labels.map((label, i) => {
          const chosen = second === !!i;
          return (
            <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: chosen }} onPress={() => { if (!chosen) { touch.tick(); onChange(!!i); } }} style={{ flex: 1, height: 48, alignItems: "center", justifyContent: "center" }}>
              <T as="strong" tone={chosen ? color.ink : color.soft}>{label}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
