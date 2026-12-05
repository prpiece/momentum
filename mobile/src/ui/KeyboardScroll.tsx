import { Platform, ScrollView, type ScrollViewProps } from "react-native";
import { useKeyboardHeight } from "./Sheet";

/** A ScrollView the keyboard never covers (MOB-13): iOS insets itself; Android (edge-to-edge) gets bottom padding as tall as the keyboard. */
export function KeyboardScroll({ contentContainerStyle, ...props }: ScrollViewProps) {
  const kb = useKeyboardHeight();
  // Android < API 35 already resizes via windowSoftInputMode="adjustResize"; manual padding only needed on edge-to-edge API 35+.
  const edgeToEdgeAndroid = Platform.OS === "android" && Number(Platform.Version) >= 35;
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      {...props}
      contentContainerStyle={[contentContainerStyle, edgeToEdgeAndroid && kb ? { paddingBottom: kb + 16 } : null]}
    />
  );
}
