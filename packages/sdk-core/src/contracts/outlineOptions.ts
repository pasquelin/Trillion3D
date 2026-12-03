import { positiveSetting, rulesOf } from './settingRules.ts'

/**
 * The outline of a selection (`effect.outline`, `../world/effect/outline.ts`): its colour and its
 * width, the defaults and the rule its member, `effect.outline` and a write by name read. None is
 * read from a scene; all are the page's to change.
 *
 * - color `#ff9f1c`, declared: the selection orange editors use, which few lit surfaces share.
 *   Shown as written: the line is laid over the display image, past exposure and tone curve.
 * - thickness 2, above 0 and up to 32, declared: a line read at a glance without hiding the edge it
 *   follows. Sensitivity: linear in width and quadratic in nothing — each pixel of the image reads
 *   `2·⌈t·dpr⌉ + 1` identifiers across and as many line widths down (`outlineWgsl.ts`), so the
 *   pass's cost grows with the width, not its square.
 */
export const OUTLINE_COLOR = 0xff9f1c

/** The widest line, in CSS pixels: past it the two scans of each pixel outgrow the frame. */
const OUTLINE_MAX_THICKNESS = 32

/** The line's width, by field (`OUTLINE_COLOR` says its default and its sensitivity). */
export const OUTLINE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The line's width outside the silhouette, in CSS pixels; above 0, up to 32. Takes a number
     *  above 0, at most 32. @defaultValue 2 */
    thickness: {
      ...positiveSetting('thickness', 2, `a number above 0, at most ${OUTLINE_MAX_THICKNESS}`),
      range: [0, OUTLINE_MAX_THICKNESS],
    },
  }))()
