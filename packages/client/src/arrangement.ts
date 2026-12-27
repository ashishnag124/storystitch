/**
 * How the editor's parts share the screen:
 *
 * - `stacked`: collage, tools, then tabs, top to bottom. Every phone held upright.
 * - `rail`: the tabs move to the side, so a short, wide screen keeps its height for the collage. iPhone Duo closed, or
 *   one of two apps sharing it open.
 * - `halves`: collage on the left half, tools on the right, tabs on the side. iPhone Duo open: the fold runs between
 *   the halves, never through the collage.
 */
export type Arrangement = "stacked" | "rail" | "halves";

/** Worked out from the space the app has, not the device, because iPhone Duo resizes the app as it opens and closes. */
export function arrangementFor({ width, height }: { width: number; height: number }): Arrangement {
  if (width > height && width >= 700) return "halves";
  // Upright phones, from the SE (375 × 667) up, are narrower than 0.6 of their height. Tall enough, and nothing needs to move.
  if (width >= 440 && height < 800 && width / height > 0.6) return "rail";
  return "stacked";
}
