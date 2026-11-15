/**
 * THE LEVEL A COMPONENT IS DRAWN AT: the coarsest whose error (`levelErrors.ts`) covers at most
 * the world's `pixelError` on the screen at the component's nearest point — the rule of the
 * cluster cut (`docs/engine/webgpu-page-raster/the-cut.md`), so a level changes where the change
 * is below a pixel, never a pop. The same arithmetic in every view the world draws: one mesh draws
 * a component in all of them, at the finest level any of them asks (`frame.ts`, `levelFor`).
 */

/** A level coarser than the one drawn is taken only past this share more distance: a component
 *  at the edge of two levels does not flip between them as the eye trembles. */
const COARSER_MARGIN = 0.1

/**
 * The screen's scale of an error, `pixels = error · scale / distance` for a perspective eye
 * (`perspective` true), `pixels = error · scale` for an orthographic one: half the drawn height
 * in pixels over the tangent of half the field of view (`slope`, zoom included), or over half the
 * box's height, divided by `pixelError`. A `pixelError` of 0 or less keeps level 0 everywhere.
 */
export function lodScale(height: number, slope: number, pixelError: number) {
  if (!(pixelError > 0)) return Infinity
  return height / 2 / slope / pixelError
}

/**
 * The level of a component whose levels err by `errors` (never falling) at `distance` from the
 * eye — 1 for an orthographic one —, drawn at `current` now (`-1` for none): the coarsest whose
 * error shows under a pixel, a coarser one than `current` only past `COARSER_MARGIN` more.
 */
export function levelAt(
  errors: ArrayLike<number>,
  distance: number,
  scale: number,
  current: number,
) {
  let level = 0
  while (level + 1 < errors.length && errors[level + 1] * scale <= distance) level++
  if (current < 0) return level
  while (level > current && errors[level] * scale * (1 + COARSER_MARGIN) > distance) level--
  return level
}
