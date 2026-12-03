// The visible law's judge (#1618): the engine's image read as its object-ID view, held to the
// brute-force reference of the same pose (`reference.ts`). Pure.
//
// THE RULE. An object is required in the engine's image where the reference shows it on at least
// `LEAST_PIXELS` pixels AND at least `thicknessNeeded(pixelError)` pixels thick — the side of the
// largest square of pixel centres it covers whole (`thicknessOf`). Why that thickness: the cut's own
// bound lets a coarser level stray `pixelError` pixels from the finer one (`DEFAULT_PIXEL_ERROR`,
// `sdk-core/src/lod/policy.ts`), on each side of an object, so an object `w` pixels across may be
// drawn `w − 2·pixelError` across; a span at least one pixel across holds a pixel centre wherever it
// lies, so `w ≥ 2·pixelError + 1` is owed a pixel. Covering `k` consecutive centres only proves
// `w > k − 1`, hence `k ≥ 2·pixelError + 2`: 4 pixels at the default error of 1. A thinner object may
// be lost within the error the view was asked to accept: noted THIN, never a failure — a person
// reads the thin list for what the rule cannot call, a sliver lost only on the frame it comes from
// behind another. Both images are drawn at the same resolution with no jitter (`no-temporal-aa`) and
// the same pixel-centre, top-left coverage (`reference.ts`): the rasters agree to the pixel, so the
// rule owes them nothing more.
// An object required and drawn on no pixel is MISSING: the law fails.
import { TRANSFERS, idOf, type Transfer } from './palette.ts'

/** The pixels an object must cover in the reference for its absence to count. */
export const LEAST_PIXELS = 16

/** The thickness an object must have in the reference, in covered pixel centres, for its absence
 *  to be a loss at the screen error `pixelError` (THE RULE). */
export const thicknessNeeded = (pixelError: number) => Math.ceil(2 * pixelError) + 2

/** Each identifier's pixels in an image of identifiers. */
export function pixelsOf(ids: ArrayLike<number>) {
  const counts = new Map<number, number>()
  for (let k = 0; k < ids.length; k++) if (ids[k]) counts.set(ids[k], (counts.get(ids[k]) ?? 0) + 1)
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

/** An object the engine drew on no pixel where the reference shows it: its pixels and thickness
 *  there. */
export type Absent = { id: number; pixels: number; thickness: number }

/** The engine's `drawn` image held to `reference`, `width` a row, at the screen error `pixelError`
 *  (THE RULE above): the objects missing, those absent but thin, and the share of the reference's
 *  covered pixels whose engine pixel names the same object — how well the images agree, the read of
 *  the ID view checked by it. */
export function judgeImages(
  reference: Uint16Array,
  drawn: Uint16Array,
  width: number,
  pixelError: number,
) {
  const want = pixelsOf(reference),
    got = pixelsOf(drawn)
  const needed = thicknessNeeded(pixelError)
  const missing: Absent[] = [],
    thin: Absent[] = []
  for (const [id, pixels] of want) {
    if (pixels < LEAST_PIXELS || got.get(id)) continue
    const thickness = thicknessOf(reference, width, id)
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
 *  `pixelError`, through `held` — or, on
 *  the first frame, through the transfer under which it names the most of the reference's pixels
 *  alike (`palette.ts`). */
export function readFrame(
  image: { rgba: Uint8Array; width: number; height: number },
  reference: Uint16Array,
  held: Transfer | undefined,
  pixelError: number,
) {
  const tried = (held ? [held] : TRANSFERS).map((transfer) => {
    const drawn = engineIds(image.rgba, image.width, image.height, transfer)
    return { transfer, drawn, verdict: judgeImages(reference, drawn, image.width, pixelError) }
  })
  return tried.reduce((best, next) =>
    next.verdict.agreement > best.verdict.agreement ? next : best,
  )
}
