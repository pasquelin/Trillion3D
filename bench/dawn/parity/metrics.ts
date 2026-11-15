// The measures of one cell of the reference matrix (#1598) on one engine's captures in one view,
// each read from that engine's images alone, so the two engines are measured the same way:
// - `still`: over the consecutive captures of a still window, what moves from an image to the next
//   (the noise and shimmer a held view shows), by tile, the moving objects' pixels left out;
// - `moving`: the same over consecutive captures while the camera moves (the image's own motion is
//   in it: read beside the other engine's, never alone);
// - `recover`: after a stop or a cut, what moves from an image to the next, image by image, and how
//   many images pass until it stays at its floor (the still window's, else its own last images');
// - `trail`: where a moving object stood four images before and no longer stands, the difference
//   between an image and the one 8 later — what a history leaves behind a moving object (ghosting),
//   read only where the camera stands.
import type { Picture } from '../ghost/judge.ts'
import type { MatrixCell, Window } from './cells.ts'
import {
  change,
  changeByTile,
  meanChange,
  regionMask,
  toPixels,
  type Change,
  type Share,
} from './regions.ts'

/** Images back to where a moving object stood, and forward to the image a trail is held to. */
const TRAIL_BACK = 4
const TRAIL_AHEAD = 8
/** The fewest pixels a trail region is read on. */
const TRAIL_PIXELS = 1000
/** Share of the image a focus box is grown by on each side before it is left out of a trail region:
 *  its edge, blurred by motion, is the object's, not its trail. */
const TRAIL_MARGIN = 0.01

export type CellMetrics = {
  frames: number
  still: { pairs: number; tiles: Record<string, Change> } | null
  moving: { pairs: number; all: Change } | null
  recover: {
    from: number
    curve: [number, number][]
    floor: number
    settleFrames: number | null
  } | null
  trail: { pairs: number; all: Change; worst: { frame: number; mean: number } | null } | null
}

/** The pairs of consecutive images both captured inside `windows`. */
export const consecutivePairs = (
  windows: readonly Window[] | undefined,
  have: ReadonlySet<number>,
) =>
  (windows ?? []).flatMap(([a, b]) => {
    const pairs: [number, number][] = []
    for (let f = a; f < b; f++) if (have.has(f) && have.has(f + 1)) pairs.push([f, f + 1])
    return pairs
  })

/** The image after which a recovery curve (`[frame, share over 8]` pairs) stays at most `floor`
 *  with a little room — a quarter more and a tenth of a percent —, counted from `from`; `null` where
 *  it never does. */
export function settleFrames(curve: readonly [number, number][], floor: number, from: number) {
  const bound = floor * 1.25 + 0.001
  let settled: number | null = null
  for (const [frame, share] of curve) {
    if (share > bound) settled = null
    else settled ??= frame
  }
  return settled === null ? null : settled - from
}

const grown = ([x0, y0, x1, y1]: Share, by: number): Share => [x0 - by, y0 - by, x1 + by, y1 + by]

/** The measures of `cell` on the images `taken` (their numbers), `load` reading one. */
export function cellMetrics(
  cell: MatrixCell,
  taken: readonly number[],
  load: (frame: number) => Picture,
): CellMetrics {
  const have = new Set(taken)
  // The last pictures read, a few at most: the trail reads an image and the one 8 later.
  const cache = new Map<number, Picture>()
  const read = (frame: number) => {
    let picture = cache.get(frame)
    if (!picture) {
      picture = load(frame)
      cache.set(frame, picture)
      if (cache.size > 10) cache.delete(cache.keys().next().value!)
    }
    return picture
  }
  const objectsAt = (frame: number, width: number, height: number) =>
    (cell.objects[String(frame)] ?? []).map(([x0, y0, x1, y1]) =>
      toPixels([x0, y0, x1, y1], width, height),
    )

  const stillPairs = consecutivePairs(cell.windows.still, have)
  const still = stillPairs.length
    ? (() => {
        const byTile = stillPairs.map(([f, g]) => {
          const [a, b] = [read(f), read(g)]
          const outside = [...objectsAt(f, a.width, a.height), ...objectsAt(g, a.width, a.height)]
          return changeByTile(
            a,
            b,
            outside.length ? regionMask(a.width, a.height, null, outside) : null,
          )
        })
        const tiles = Object.fromEntries(
          Object.keys(byTile[0]).map((tile) => [tile, meanChange(byTile.map((t) => t[tile]))]),
        )
        return { pairs: stillPairs.length, tiles }
      })()
    : null

  const movingPairs = consecutivePairs(cell.windows.moving, have)
  const moving = movingPairs.length
    ? {
        pairs: movingPairs.length,
        all: meanChange(movingPairs.map(([f, g]) => changeByTile(read(f), read(g), null).all)),
      }
    : null

  const [recovering] = cell.windows.recover ?? []
  const recoverPairs = recovering ? consecutivePairs([recovering], have) : []
  const recover = recoverPairs.length
    ? (() => {
        const curve = recoverPairs.map(([f, g]): [number, number] => {
          const [a, b] = [read(f), read(g)]
          const outside = [...objectsAt(f, a.width, a.height), ...objectsAt(g, a.width, a.height)]
          const mask = outside.length ? regionMask(a.width, a.height, null, outside) : null
          return [g, changeByTile(a, b, mask).all.over8]
        })
        const tail = curve
          .slice(-3)
          .map(([, share]) => share)
          .sort((x, y) => x - y)
        const floor = still?.tiles.all.over8 ?? tail[(tail.length - 1) >> 1]
        const from = recovering[0]
        return { from, curve, floor, settleFrames: settleFrames(curve, floor, from) }
      })()
    : null

  const trailPairs =
    cell.trail && cell.focusBoxes
      ? taken.filter(
          (f) => f >= TRAIL_BACK && have.has(f + TRAIL_AHEAD) && cell.focusBoxes![f - TRAIL_BACK],
        )
      : []
  const trailChanges: { frame: number; change: Change }[] = []
  for (const f of trailPairs) {
    const [a, b] = [read(f), read(f + TRAIL_AHEAD)]
    const boxes = cell.focusBoxes!
    const outside = [boxes[f], boxes[f + TRAIL_AHEAD]]
      .filter((box): box is Share => box !== null)
      .map((box) => toPixels(grown(box, TRAIL_MARGIN), a.width, a.height))
    const mask = regionMask(
      a.width,
      a.height,
      toPixels(boxes[f - TRAIL_BACK]!, a.width, a.height),
      outside,
    )
    const measured = change(a, b, mask)
    if (measured.pixels >= TRAIL_PIXELS) trailChanges.push({ frame: f, change: measured })
  }
  const worst = trailChanges.reduce<{ frame: number; mean: number } | null>(
    (most, { frame, change: c }) => (!most || c.mean > most.mean ? { frame, mean: c.mean } : most),
    null,
  )
  const trail = trailChanges.length
    ? { pairs: trailChanges.length, all: meanChange(trailChanges.map((t) => t.change)), worst }
    : null
  return { frames: taken.length, still, moving, recover, trail }
}
