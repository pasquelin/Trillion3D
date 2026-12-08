// The visible law's judge (#1618): the engine's image read as its object-ID view, held to the
// brute-force reference of the same pose (`reference.ts`). Pure.
//
// THE RULE. An object is required in the engine's image where the CPU image shows it on at least
// `LEAST_PIXELS` pixels AND at least `thicknessNeeded` pixel centres thick — the side of the
// largest square of centres it covers whole (`thicknessOf`):
// - inside a merged cell (`cells.ts`), `2·pixelError + 2`: its merged mesh's coarser levels may
//   stray `pixelError` pixels from the finer one (`DEFAULT_PIXEL_ERROR`, `sdk-core/src/lod/policy.ts`)
//   on each side, so an object `w` pixels across may be drawn `w − 2·pixelError` across; a span a
//   pixel across holds a centre wherever it lies, so `w ≥ 2·pixelError + 1` is owed a pixel, and
//   covering `k` consecutive centres only proves `w > k − 1`: `k ≥ 2·pixelError + 2`, 4 at an error of
//   1;
// - outside any merged cell, 2: a plain box has no coarser level, its one cluster is drawn whole,
//   and two centres across prove a span over a pixel, which holds a centre wherever it lies.
// A thinner object may be lost within the error the view was asked to accept: noted THIN, never a
// failure — a person reads the thin list for what the rule cannot call.
// An object counts as drawn only by its pixels in its own footprint — where the CPU image shows it,
// or within `pixelError` pixels of it for an object of a merged cell, which a coarser level may
// move that far —: a pixel of its colour anywhere else, such as a blend of two neighbours' colours
// that lands on its level (`palette.ts`), never makes a lost object present. Both images are drawn
// at the same resolution (`world.renderScale` 1, asserted), with no jitter and no spatial
// antialiasing (`no-temporal-aa`; no multisampled pass draws the main view), and the same
// pixel-centre, top-left coverage (`reference.ts`): the rasters agree to the pixel.
// An object required and drawn on no pixel of its footprint is MISSING: the law fails.
import { countBy } from '../../../../packages/math/src/sequence/counts.ts'
import { TRANSFERS, idOf, type Transfer } from './palette.ts'

/** The pixels an object must cover in the CPU image for its absence to count. */
export const LEAST_PIXELS = 16

/** The thickness an object must have in the CPU image, in covered pixel centres, for its absence
 *  to be a loss at the screen error `pixelError`, inside a merged cell (`merged`) or not (THE RULE). */
export const thicknessNeeded = (pixelError: number, merged: boolean) =>
  merged ? Math.ceil(2 * pixelError) + 2 : 2

/** How far from its reference footprint an object's engine pixels count, in pixels (THE RULE). */
export const footprintReach = (pixelError: number, merged: boolean) =>
  merged ? Math.ceil(pixelError) : 0

/** Each identifier's pixels in `drawn` that lie in its own footprint in `reference`, `width` a row:
 *  where `reference` names it within `reach(id)` pixels, along both axes. */
export function pixelsNear(
  reference: Uint16Array,
  drawn: Uint16Array,
  width: number,
  reach: (id: number) => number,
) {
  const height = reference.length / width
  const counts = new Map<number, number>()
  for (let k = 0; k < drawn.length; k++) {
    const id = drawn[k]
    if (!id) continue
    const r = reach(id),
      x = k % width,
      y = (k - x) / width
    let near = false
    for (let dy = -r; dy <= r && !near; dy++)
      for (let dx = -r; dx <= r && !near; dx++) {
        const [u, v] = [x + dx, y + dy]
        near = u >= 0 && v >= 0 && u < width && v < height && reference[v * width + u] === id
      }
    if (near) countBy(counts, id, 1)
  }
  return counts
}

/** Each identifier's pixels in an image of identifiers. */
export function pixelsOf(ids: ArrayLike<number>) {
  const counts = new Map<number, number>()
  for (let k = 0; k < ids.length; k++) if (ids[k]) countBy(counts, ids[k], 1)
  return counts
}

/** The side of the largest square of pixels object `id` covers whole in `ids`, `width` a row. */
export function thicknessOf(ids: Uint16Array, width: number, id: number) {
  const height = ids.length / width
  const side = new Uint16Array(ids.length)
  let most = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const k = y * width + x
      if (ids[k] !== id) continue
      side[k] = x && y ? 1 + Math.min(side[k - 1], side[k - width], side[k - width - 1]) : 1
      if (side[k] > most) most = side[k]
    }
  return most
}

/** The engine's image (RGBA rows, top first) read as its object-ID view through `transfer`. */
export function engineIds(rgba: Uint8Array, width: number, height: number, transfer: Transfer) {
  const ids = new Uint16Array(width * height)
  for (let k = 0; k < ids.length; k++)
    ids[k] = idOf(rgba[k * 4], rgba[k * 4 + 1], rgba[k * 4 + 2], transfer)
  return ids
}

/** An object the engine drew on no pixel where the CPU image shows it: its pixels and thickness
 *  there. */
export type Absent = { id: number; pixels: number; thickness: number }

/** The engine's `drawn` image held to `reference`, `width` a row, at the screen error `pixelError`,
 *  the objects of `merged` lying in a merged cell (THE RULE above): the objects missing, those absent
 *  but thin, and the share of the CPU image's covered pixels whose engine pixel names the same
 *  object — how well the images agree, the read of the ID view checked by it. */
export function judgeImages(
  reference: Uint16Array,
  drawn: Uint16Array,
  width: number,
  pixelError: number,
  merged: ReadonlySet<number>,
) {
  const want = pixelsOf(reference),
    got = pixelsNear(reference, drawn, width, (id) => footprintReach(pixelError, merged.has(id)))
  const missing: Absent[] = [],
    thin: Absent[] = []
  for (const [id, pixels] of want) {
    if (pixels < LEAST_PIXELS || got.get(id)) continue
    const thickness = thicknessOf(reference, width, id)
    const needed = thicknessNeeded(pixelError, merged.has(id))
    ;(thickness >= needed ? missing : thin).push({ id, pixels, thickness })
  }
  let covered = 0,
    same = 0
  for (let k = 0; k < reference.length; k++)
    if (reference[k]) {
      covered++
      if (drawn[k] === reference[k]) same++
    }
  return { missing, thin, agreement: covered ? same / covered : 1 }
}

/** The engine's image read as identifiers and judged against `reference` at the view's screen error
 *  `pixelError`, the objects of `merged` in merged cells, through `held` — or, on the first frame
 *  judged, through the transfer under which it names the most of the CPU image's pixels alike
 *  (`palette.ts`). */
export function readFrame(
  image: { rgba: Uint8Array; width: number; height: number },
  reference: Uint16Array,
  held: Transfer | undefined,
  pixelError: number,
  merged: ReadonlySet<number>,
) {
  const tried = (held ? [held] : TRANSFERS).map((transfer) => {
    const drawn = engineIds(image.rgba, image.width, image.height, transfer)
    const verdict = judgeImages(reference, drawn, image.width, pixelError, merged)
    return { transfer, drawn, verdict }
  })
  return tried.reduce((best, next) =>
    next.verdict.agreement > best.verdict.agreement ? next : best,
  )
}
