import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

/** Not every phone can, and one where touch feedback is switched off stays still. */
const feel = (how: () => Promise<void>) => () => { if (Platform.OS !== "web") void how().catch(() => undefined); };
/** What the finger feels. One meaning each, the same all over the app. */
export const touch = {
  /** A button, or one word more under a sliding finger */ tick: feel(() => Haptics.selectionAsync()),
  /** Words are chosen */ chosen: feel(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  /** Something is kept: a note, a bookmark, a finished round */ kept: feel(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  /** Something is deleted */ gone: feel(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  /** It did not work */ failed: feel(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
