import type { Scene } from "@storystitch/client";
import { useEffect, useRef, type ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from "react-native";
import { Diagram } from "./platform/Diagram";
import { colors, fontFamily } from "./theme";
import { Choice } from "./ui/Choice";

interface Props {
  options: Scene[];
  current: Scene;
  onSelect: (option: Scene) => void;
  /** Ids of the user's own saved layouts among the options, marked "Yours". */
  mine?: Set<string>;
  /** Shown first in the strip, pinned while the layouts scroll, as tall as they are (Shuffle). */
  leading?: ReactNode;
  /** Rows that scroll up and down, for when there is height to spare. */
  wrap?: boolean;
}

/** Each layout option drawn as a plain diagram of its cells. With `leading`, the chosen one scrolls into view. */
export function LayoutStrip({ options, current, onSelect, mine, leading, wrap = false }: Props) {
  const scroll = useRef<ScrollViewInstance>(null);
  const view = useRef({ start: 0, length: 0 });
  const thumbs = useRef(new Map<string, { start: number; length: number }>());
  // Shuffle can choose a layout scrolled out of sight.
  const follow = Boolean(leading);
  useEffect(() => {
    const thumb = thumbs.current.get(current.layout.id);
    const { start, length } = view.current;
    if (!follow || !thumb || !length) return;
    const show = (to: number) => scroll.current?.scrollTo({ [wrap ? "y" : "x"]: to, animated: true });
    if (thumb.start < start) show(thumb.start);
    else if (thumb.start + thumb.length > start + length) show(thumb.start + thumb.length - length);
  }, [current.layout.id, follow, wrap]);

  const strip = (
    <ScrollView
      // Turning a scrolled strip sideways would keep its old offset, so each direction gets its own.
      key={wrap ? "rows" : "strip"}
      ref={scroll}
      horizontal={!wrap}
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={32}
      onScroll={(e) => (view.current.start = wrap ? e.nativeEvent.contentOffset.y : e.nativeEvent.contentOffset.x)}
      onLayout={(e) => (view.current.length = wrap ? e.nativeEvent.layout.height : e.nativeEvent.layout.width)}
    >
      <View role="radiogroup" aria-label="Layouts" style={[styles.strip, wrap && styles.wrap]}>
        {options.map((option) => {
          const checked = option.layout.id === current.layout.id;
          const yours = mine?.has(option.layout.id);
          return (
            <Choice
              key={option.layout.id}
              role="radio"
              aria-checked={checked}
              aria-label={yours ? `${option.layout.name} (yours)` : option.layout.name}
              onPress={() => onSelect(option)}
              onLayout={(e) => {
                const { x, y, width, height } = e.nativeEvent.layout;
                thumbs.current.set(option.layout.id, wrap ? { start: y, length: height } : { start: x, length: width });
              }}
              style={[styles.thumb, checked && styles.checked]}
            >
              <Diagram option={option} checked={checked} />
              {yours && (
                <Text aria-hidden style={styles.yours}>
                  Yours
                </Text>
              )}
            </Choice>
          );
        })}
      </View>
    </ScrollView>
  );
  if (!leading) return strip;
  return (
    <View style={[styles.row, wrap && styles.fill]}>
      {/* Beside rows, it keeps its size instead of stretching to their height. */}
      <View style={[styles.leading, wrap && styles.top]}>{leading}</View>
      <View style={styles.fill}>{strip}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  /** `leading` stretches to the strip's height. */
  row: { flexDirection: "row" },
  leading: { flexDirection: "row" },
  top: { height: 110 },
  fill: { flex: 1, minWidth: 0 },
  strip: { flexDirection: "row", gap: 10, paddingVertical: 4, paddingHorizontal: 2 },
  wrap: { flexWrap: "wrap" },
  thumb: { padding: 3, borderWidth: 2, borderColor: "transparent", borderRadius: 10 },
  checked: { borderColor: colors.accent, transform: [{ scale: 1.04 }] },
  yours: { position: "absolute", top: -2, alignSelf: "center", paddingHorizontal: 6, borderRadius: 999, overflow: "hidden", backgroundColor: colors.accent, color: colors.accentText, fontFamily, fontSize: 11, fontWeight: "800" },
});
