import { arrangementFor, type Arrangement } from "@storystitch/client";
import { Platform, type ViewStyle } from "react-native";
import { useSafeAreaFrame, useSafeAreaInsets } from "react-native-safe-area-context";

/** iPhone Duo keeps its clock and camera in a strip down one side, at least this wide. The tabs share it, as Apple's do. */
const STRIP = 60;
/** Where the clock and battery end, down that strip. */
const STATUS_END = 160;

interface Sides {
  arrangement: Arrangement;
  /** How wide the left half is, up to the fold, which is halfway across the screen. */
  leftHalf: number;
  /** Tabs down the side, over the system's strip when there is one. */
  rail: ViewStyle | null;
  /** The strip, and so the rail, is on the left: iPhone Duo's left app of two. */
  railLeft: boolean;
}

/** How to arrange the editor in the space the app has now. The web always stacks. */
export function useArrangement(): Sides {
  const frame = useSafeAreaFrame();
  const insets = useSafeAreaInsets();
  const arrangement = Platform.OS === "ios" ? arrangementFor(frame) : "stacked";
  const railLeft = insets.left > insets.right;
  const strip = Math.max(insets.left, insets.right);
  let rail: ViewStyle | null = null;
  if (arrangement !== "stacked") {
    // The editor starts inside the safe area, so a negative margin reaches back out over the strip.
    rail = strip >= STRIP ? { width: strip, [railLeft ? "marginLeft" : "marginRight"]: -strip, paddingTop: STATUS_END - insets.top, backgroundColor: "transparent" } : { width: 72 };
  }
  return { arrangement, leftHalf: frame.width / 2 - insets.left, rail, railLeft };
}
