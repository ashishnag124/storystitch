// The layout editor on iOS: a full-screen view for changing a layout, to use in the collage or save to an account.
// useLayoutEditor does the work; this draws it with Skia and feeds it touches.
import { Canvas, Picture, createPicture, type SkImage } from "@shopify/react-native-skia";
import type { PaletteShape } from "@storystitch/layout-engine";
import type { Layout, Point, SavedLayout } from "@storystitch/shared";
import { STORY_CANVAS } from "@storystitch/shared";
import type { Start, Style } from "@storystitch/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, KeyboardAvoidingView, PanResponder, StyleSheet, Text, TextInput, View, type AccessibilityActionEvent, type GestureResponderEvent, type HostInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, fontFamily, type as typography } from "../theme";
import { DrawOutline, SaveActions, UseActions } from "../LayoutSheetActions";
import { ToolGrid } from "../ui/Actions";
import { useArrangement } from "../useArrangement";
import { Button } from "../ui/Button";
import { useLayoutEditor, type CellMover, type Handle, type Move } from "../useLayoutEditor";
import type { Photo } from "./photos.native";
import { haptic } from "./motion.native";
import { PhotoTray, THUMB, Thumb } from "./PhotoTray.native";
import { SHAPE_BUTTON, ShapePalette } from "./ShapePalette.native";
import { ShapeGlyph } from "../ui/ShapeGlyph";
import { blurredImage, drawDraft, hasBlurredBackground, previewOf } from "./render.native";

interface Props {
  photos: Photo[];
  style: Style;
  start: Start;
  signedIn: boolean;
  onCancel: () => void;
  onUse: (layout: Layout, order: number[]) => void;
  onSaved: (saved: SavedLayout, order: number[]) => void;
}

/** Calls the latest `on` for every touch, whichever render the responder was made in. */
function useFingers(on: { down: (e: GestureResponderEvent) => void; move: (e: GestureResponderEvent) => void; up: () => void }) {
  const latest = useRef(on);
  useEffect(() => {
    latest.current = on;
  });
  return useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- these run on touch events, never during render.
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => latest.current.down(e),
        onPanResponderMove: (e) => latest.current.move(e),
        onPanResponderRelease: () => latest.current.up(),
        onPanResponderTerminate: () => latest.current.up(),
      }),
    [],
  );
}

const fingersOf = (e: GestureResponderEvent): Point[] => e.nativeEvent.touches.map((t) => ({ x: t.pageX, y: t.pageY }));

/** Lets VoiceOver move something that a finger would drag, and says where it ended up. */
function useVoiceOverMoves(moves: Move[], value: string) {
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) AccessibilityInfo.announceForAccessibility(value);
    moved.current = false;
  }, [value]);
  // Swipes need the adjustable trait, which only accessibilityRole sets, and aren't listed as actions too.
  const adjustable = moves[0]?.name === "increment";
  return {
    accessible: true,
    accessibilityRole: adjustable ? ("adjustable" as const) : undefined,
    accessibilityValue: { text: value },
    accessibilityActions: adjustable ? undefined : moves.map(({ name }) => ({ name })),
    onAccessibilityAction: (e: AccessibilityActionEvent) => {
      const refusal = moves.find((m) => m.name === e.nativeEvent.actionName)?.run();
      if (refusal) AccessibilityInfo.announceForAccessibility(refusal);
      else moved.current = true;
    },
  };
}

function Grip({ handle }: { handle: Handle }) {
  if (handle.kind === "across") return <View style={[styles.grip, { width: 44, height: 14 }]} />;
  if (handle.kind === "down") return <View style={[styles.grip, { width: 14, height: 44 }]} />;
  if (handle.kind === "line") return <View style={[styles.grip, { width: 30, height: 30 }]} />;
  return <View style={[styles.grip, { width: 24, height: 24 }, handle.kind === "rotate" && { backgroundColor: colors.coral }]} />;
}

interface HandleProps {
  handle: Handle;
  onGrab: (handle: Handle, e: GestureResponderEvent) => void;
  onMove: (x: number, y: number) => void;
  onEnd: () => void;
}

function LineOrHandle({ handle, onGrab, onMove, onEnd }: HandleProps) {
  const fingers = useFingers({
    down: (e) => onGrab(handle, e),
    move: (e) => onMove(e.nativeEvent.pageX, e.nativeEvent.pageY),
    up: onEnd,
  });
  const voiceOver = useVoiceOverMoves(handle.moves, handle.value);
  return (
    <View testID="builder-handle" aria-label={handle.label} pointerEvents="box-only" style={[styles.handle, handle.box]} {...voiceOver} {...fingers.panHandlers}>
      <Grip handle={handle} />
    </View>
  );
}

/**
 * VoiceOver's way to move the chosen photo. It can't share the preview: there, swiping up and down chooses a photo,
 * and on an element with named actions the same swipes step through those. Fingers pass through to the preview.
 */
function MoveCell({ mover }: { mover: CellMover }) {
  const voiceOver = useVoiceOverMoves(mover.moves, mover.value);
  return <View aria-label={mover.label} pointerEvents="none" style={[styles.handle, mover.box]} {...voiceOver} />;
}

export default function LayoutEditor({ photos, style, start, signedIn, onCancel, onUse, onSaved }: Props) {
  const insets = useSafeAreaInsets();
  const origin = useRef<Point>({ x: 0, y: 0 });
  const editor = useLayoutEditor({ photos, style, start, onUse, onSaved, frameOrigin: () => origin.current });
  const { layout, order, crops, selected, dropTarget, fade, problems, view, fit, handles, tools, finishDrag, countText, saving, setSaving } = editor;
  // Only open wide is there room beside the preview. Everywhere else the tools go below it.
  const { arrangement, leftHalf } = useArrangement();
  const halves = arrangement === "halves";
  const [fingerCount, setFingerCount] = useState(0);
  const root = useRef<HostInstance>(null);
  // A light tick when something snaps, or a photo lifts out of its shape.
  const { snapTicks } = editor;
  const ticked = useRef(snapTicks);
  useEffect(() => {
    if (snapTicks !== ticked.current) haptic();
    ticked.current = snapTicks;
  }, [snapTicks]);
  const previewBox = useRef<HostInstance>(null);
  /** Where the editor's top left is on screen: the photo being dragged is placed by page coordinates. */
  const [rootOrigin, setRootOrigin] = useState<Point>({ x: 0, y: 0 });

  const imageFor = useCallback((i: number) => previewOf(photos[i]!), [photos]);
  const first = order.find((o) => o >= 0) ?? 0;
  const scene = useMemo(() => ({ layout, style, order: order.map((o) => (o >= 0 ? o : first)), crops: [] }), [layout, style, order, first]);
  const blur = hasBlurredBackground(scene);
  const blurred: SkImage | null = useMemo(() => (blur ? blurredImage(STORY_CANVAS, imageFor(first)) : null), [blur, first, imageFor]);

  const picture = useMemo(
    () =>
      createPicture((canvas) => {
        canvas.scale(view.width / STORY_CANVAS.width, view.width / STORY_CANVAS.width);
        drawDraft(canvas, STORY_CANVAS, scene, crops, order, imageFor, blurred, selected, problems.flatMap((p) => p.cells), dropTarget, fade);
      }),
    [view.width, scene, crops, order, imageFor, blurred, selected, problems, dropTarget, fade],
  );

  /** Where the preview is on screen, from a touch on something `at` this far into it. Its size changes with the tools. */
  function findOrigin(e: GestureResponderEvent, at: Point) {
    const { pageX, pageY, locationX, locationY } = e.nativeEvent;
    origin.current = { x: pageX - locationX - at.x, y: pageY - locationY - at.y };
  }
  /** A photo dragged from the tray lands by where the preview is, which isn't known from touches on the tray. */
  function measureForDrag() {
    root.current?.measureInWindow((rx, ry) => setRootOrigin({ x: rx, y: ry }));
    previewBox.current?.measureInWindow((px, py) => (origin.current = { x: px, y: py }));
  }
  function grabPhoto(photo: number, x: number, y: number) {
    measureForDrag();
    editor.tray!.grab(photo, x, y);
  }
  function grabShape(shape: PaletteShape, x: number, y: number) {
    measureForDrag();
    editor.palette!.grab(shape, x, y);
  }
  function grabHandle(handle: Handle, e: GestureResponderEvent) {
    findOrigin(e, { x: handle.box.left, y: handle.box.top });
    editor.grabHandle(handle, e.nativeEvent.pageX, e.nativeEvent.pageY);
  }

  const preview = useFingers({
    down: (e) => {
      findOrigin(e, { x: 0, y: 0 });
      // A photo lifted out of a shape follows the finger by where the editor is on screen.
      root.current?.measureInWindow((rx, ry) => setRootOrigin({ x: rx, y: ry }));
      setFingerCount(1);
      editor.pressPreview(fingersOf(e));
    },
    move: (e) => {
      const fingers = fingersOf(e);
      if (fingers.length > fingerCount) {
        setFingerCount(fingers.length);
        editor.pressPreview(fingers);
      } else editor.movePreview(fingers);
    },
    up: () => {
      setFingerCount(0);
      finishDrag();
    },
  });

  const picking = useVoiceOverMoves(editor.pickMoves, editor.pickValue);

  return (
    <View ref={root} role="dialog" aria-modal aria-label="Layout editor" style={[StyleSheet.absoluteFill, styles.editor]}>
      <View style={styles.bar}>
        <Button label="Cancel" quiet onPress={onCancel} />
        <Text role="heading" aria-level={2} style={styles.count}>
          {countText}
        </Text>
        <Button label="Undo" quiet onPress={editor.undo} disabled={!editor.canUndo} />
        <Button label="Done" primary onPress={editor.done} />
      </View>

      <View style={[styles.body, halves && styles.beside]}>
        <View style={[styles.stage, halves && { flex: 0, width: leftHalf }]} onLayout={(e) => fit(e.nativeEvent.layout.width, e.nativeEvent.layout.height)}>
          <View style={{ width: view.width, height: view.height }}>
            <View
              ref={previewBox}
              aria-label={`Layout being edited: ${countText}`}
              style={styles.preview}
              {...picking}
              onAccessibilityTap={editor.putPickedInChosen}
              {...preview.panHandlers}
            >
              <Canvas pointerEvents="none" style={{ width: view.width, height: view.height }}>
                <Picture picture={picture} />
              </Canvas>
            </View>
            {editor.outline && <DrawOutline box={editor.outline} />}
            {editor.cellMover && <MoveCell mover={editor.cellMover} />}
            {handles.map((h) => (
              <LineOrHandle key={h.key} handle={h} onGrab={grabHandle} onMove={editor.moveHandle} onEnd={finishDrag} />
            ))}
          </View>
        </View>

        <View aria-label="Layout tools" style={[styles.tools, halves && styles.toolsHalf]}>
          <Text role="status" style={styles.status}>
            {editor.status}
          </Text>
          {editor.tray && <PhotoTray photos={photos} tray={{ ...editor.tray, grab: grabPhoto }} />}
          {editor.palette ? <ShapePalette palette={{ ...editor.palette, grab: grabShape }} /> : tools.length > 0 && <ToolGrid tools={tools} scroll={editor.toolsScroll && !halves} />}
        </View>
      </View>

      {editor.tray?.ghost && (
        <View pointerEvents="none" style={[styles.ghost, { left: editor.tray.ghost.x - rootOrigin.x - THUMB / 2, top: editor.tray.ghost.y - rootOrigin.y - THUMB / 2 }]}>
          <Thumb photo={photos[editor.tray.ghost.photo]!} />
        </View>
      )}

      {editor.palette?.ghost && (
        <View
          pointerEvents="none"
          style={[styles.ghost, styles.shapeGhost, { left: editor.palette.ghost.x - rootOrigin.x - SHAPE_BUTTON / 2, top: editor.palette.ghost.y - rootOrigin.y - SHAPE_BUTTON / 2 }]}
        >
          <ShapeGlyph shape={editor.palette.ghost.shape} />
        </View>
      )}

      {saving && (
        // The editor starts below the status bar, so the keyboard needs that much more room.
        <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={insets.top} style={styles.backdrop}>
          {signedIn ? (
            <View aria-label="Save layout" style={styles.sheet}>
              <View style={{ gap: 4 }}>
                <Text style={typography.hint}>Name</Text>
                <TextInput
                  aria-label="Name"
                  value={saving.name}
                  maxLength={40}
                  autoFocus
                  onChangeText={(name) => setSaving({ ...saving, name, error: "" })}
                  style={styles.input}
                />
              </View>
              {saving.error !== "" && (
                <Text role="alert" style={styles.notice}>
                  {saving.error}
                </Text>
              )}
              <SaveActions editor={editor} />
            </View>
          ) : (
            <View aria-label="Use your layout" style={styles.sheet}>
              <Text role="heading" aria-level={2} style={typography.title}>
                Your layout is ready
              </Text>
              <Text style={typography.body}>
                Use it in your collage now, no account needed. To keep it for your next collage, you can save it with a free account.
              </Text>
              <UseActions editor={editor} />
            </View>
          )}
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { backgroundColor: colors.bg },
  body: { flex: 1, minHeight: 0 },
  beside: { flexDirection: "row" },
  bar: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 6, paddingHorizontal: 8 },
  count: { flex: 1, fontFamily, fontSize: 16, fontWeight: "700", color: colors.text, textAlign: "center" },
  stage: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  preview: { borderRadius: 10, overflow: "hidden" },
  handle: { position: "absolute", alignItems: "center", justifyContent: "center" },
  grip: { borderWidth: 3, borderColor: colors.bg, borderRadius: 999, backgroundColor: colors.accent },
  tools: { minHeight: 128, justifyContent: "center", gap: 8, paddingTop: 10, paddingBottom: 14, paddingHorizontal: 12, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: colors.surface },
  toolsHalf: { flex: 1, minWidth: 0, gap: 16, borderTopRightRadius: 0 },
  status: { fontFamily, fontSize: 15, color: colors.muted, textAlign: "center" },
  ghost: { position: "absolute", width: THUMB, height: THUMB, overflow: "hidden", borderRadius: 12, borderWidth: 2, borderColor: colors.accent, opacity: 0.9 },
  shapeGhost: { width: SHAPE_BUTTON, height: SHAPE_BUTTON, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
  backdrop: { ...StyleSheet.absoluteFill, justifyContent: "flex-end", backgroundColor: "rgba(0, 0, 0, 0.5)" },
  sheet: { gap: 12, paddingTop: 20, paddingBottom: 28, paddingHorizontal: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: colors.surface },
  input: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.bg, color: colors.text, fontSize: 16 },
  notice: { padding: 10, borderRadius: 10, overflow: "hidden", backgroundColor: colors.warnBg, color: colors.warnText },
});
