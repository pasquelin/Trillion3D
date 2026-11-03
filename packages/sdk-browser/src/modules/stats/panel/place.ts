import type { PanelParts } from './build.ts'
import type { Layout, StatsCorner } from './layout.ts'

/** The view margin the panel keeps, CSS pixels (the stylesheet's `.75rem`), while it is not laid
 *  out yet to read its own. */
const MARGIN_PX = 12
/** The narrowest the details window stands beside the panel, CSS pixels: narrower, its tables'
 *  figures no longer fit beside their names. */
const LEAST_DETAILS_PX = 480

/** The details window's edges, each its distance from the frame's own edge, CSS pixels. */
interface DetailsInset {
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly left: number
}

/** @internal Where the details window stands in a frame of `size` (CSS pixels), the panel at
 *  `corner` spanning `panel` (its left and right edges in the frame; zero wide while it is not laid
 *  out): beside the panel — from the panel's far edge plus a margin to the opposite margin, the
 *  frame's height less its margins —, so the panel is never hidden, whichever corner it stands in.
 *  The margin is the panel's own distance from its side. Only on a frame too narrow for both
 *  (less than `LEAST_DETAILS_PX` left beside the panel) does the window cover the panel: the
 *  whole frame less its margins, the last resort. */
export function detailsInset(
  [width, height]: readonly [number, number],
  panel: { readonly left: number; readonly right: number },
  corner: StatsCorner,
): DetailsInset {
  const onLeft = corner.endsWith('left')
  const laidOut = panel.right > panel.left
  const side = onLeft ? panel.left : width - panel.right
  const margin = laidOut && side > 0 ? side : MARGIN_PX
  const whole = { top: margin, right: margin, bottom: margin, left: margin }
  if (!laidOut) return whole
  const beside = (onLeft ? width - panel.right : panel.left) - 2 * margin
  if (beside < LEAST_DETAILS_PX || height <= 0) return whole
  return onLeft
    ? { ...whole, left: panel.right + margin }
    : { ...whole, right: width - panel.left + margin }
}

/** Places the details window beside the panel as both stand now (`detailsInset`). */
function placeDetails({ area, panel, details }: PanelParts, layout: Layout) {
  const frame = area.getBoundingClientRect(),
    box = panel.getBoundingClientRect()
  const inset = detailsInset(
    [frame.right - frame.left, frame.bottom - frame.top],
    { left: box.left - frame.left, right: box.right - frame.left },
    layout.corner,
  )
  const { style } = details.root
  for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
    const px = `${Math.round(inset[edge])}px`
    if (style[edge] !== px) style[edge] = px
  }
}

/**
 * Where the panel sits: its corner (`data-corner`, bottom-left unless the viewer dragged it) and its
 * fold (`data-compact`), the details window beside it (`detailsInset`). The stylesheet anchors the
 * panel to its corner at the view's margin: in a bottom corner it stands on the bottom margin and
 * grows upward, in a top corner it hangs from the top margin; open, it is one column whose body
 * scrolls past the view's height, so nothing is ever cut. Runs on placement events only (the
 * start, a corner dropped, a fold, the frame or the panel resized), never per tick.
 */
export function placePanel(parts: PanelParts, layout: Layout) {
  if (parts.panel.dataset.corner !== layout.corner) parts.panel.dataset.corner = layout.corner
  parts.panel.toggleAttribute('data-compact', layout.compact)
  placeDetails(parts, layout)
}
