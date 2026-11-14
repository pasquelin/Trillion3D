// A reference's look at an instant, coarse (#1598): the mean colour of each cell of a 48 × 32 grid,
// display-referred, 8 bits — a few kilobytes that say what the scene looks like, where the ghost's
// numbers say only how its live image differs from a reference drawn by the same engine. An engine
// that stops drawing half the scene draws its references without it too, and the live plays agree
// with them: the anchor, kept in the repository, is what catches it.
//
// The tolerance, from what may and may not move a cell's mean (a cell is about 55 × 55 display
// pixels at 2634 × 1772, some 3000 pixels):
// - the A/A floor: about a tenth of the pixels 1 or 2 levels apart, so a cell's mean moves by less
//   than 0.3 of a level;
// - a 64-sample reference's own noise: under 8 levels a pixel where the lighting is noisiest, so
//   8 / √3000, under 0.2 of a level, a cell;
// - a live image against a reference, the anchor of a ghost A/A: its resolve against a mean of
//   samples, edges blurred or sharpened within a cell, a trail a few pixels wide across one cell:
//   a few levels on a few cells.
// So a cell MOVED is one more than `CELL_LEVELS` = 8 levels apart on a channel — past every one of
// those, under what an object gone or a shadow gone moves (tens of levels) —, and the look fails
// where more than `MOVED_SHARE` = 2 % of the cells moved (31 of 1536: an object of 2 % of the
// screen; a smaller one is left to the census) or the mean shifts by more than `SHIFT_SHARE` =
// 2.5 % of itself: an exposure 10 % off moves a display-referred value by 1.1^(1/2.2) − 1 = 4.4 %,
// every cell a little, none past 8 levels.

/** A grid of cells: across and down. */
type Grid = readonly [number, number]
/** The anchor's grid: cells across and down. */
export const ANCHOR_GRID = [48, 32] as const
/** Levels a cell's channel may move by and still be the same look. */
export const CELL_LEVELS = 8
/** The share of the cells that may move. */
export const MOVED_SHARE = 0.02
/** The share of its mean the image's mean may shift by. */
export const SHIFT_SHARE = 0.025

/** An image as decoded: RGBA8 rows, top first. */
export type Rgba = { width: number; height: number; rgba: Uint8Array }

/** The mean colour of each cell of `grid` over `image`, RGB, cells in rows, rounded to 8 bits. */
export function coarseGrid({ width, height, rgba }: Rgba, [across, down]: Grid = ANCHOR_GRID) {
  const sums = new Float64Array(across * down * 3),
    counts = new Float64Array(across * down)
  for (let y = 0; y < height; y++) {
    const row = Math.min(down - 1, Math.floor((y * down) / height)) * across
    for (let x = 0; x < width; x++) {
      const cell = row + Math.min(across - 1, Math.floor((x * across) / width))
      const at = (y * width + x) * 4
      for (let c = 0; c < 3; c++) sums[cell * 3 + c] += rgba[at + c]
      counts[cell]++
    }
  }
  return Uint8Array.from(sums, (sum, i) => Math.round(sum / Math.max(1, counts[Math.floor(i / 3)])))
}

/** How `cells` hold to `anchor` (both `coarseGrid`s of `grid`): the share of the cells moved past
 *  `CELL_LEVELS`, the worst cell (its column, row and levels), the mean's shift as a share of the
 *  anchor's, and whether the look holds. */
export function holdCells(anchor: Uint8Array, cells: Uint8Array, [across]: Grid = ANCHOR_GRID) {
  if (anchor.length !== cells.length)
    throw new Error(
      `BENCH_GHOST_ANCHOR: a grid of ${cells.length / 3} cells against ${anchor.length / 3}`,
    )
  let moved = 0,
    worst = { cell: 0, levels: 0 },
    before = 0,
    now = 0
  for (let cell = 0; cell < anchor.length / 3; cell++) {
    let apart = 0
    for (let c = 0; c < 3; c++) {
      const [a, b] = [anchor[cell * 3 + c], cells[cell * 3 + c]]
      apart = Math.max(apart, Math.abs(a - b))
      before += a
      now += b
    }
    if (apart > CELL_LEVELS) moved++
    if (apart > worst.levels) worst = { cell, levels: apart }
  }
  const share = moved / (anchor.length / 3)
  const shift = before ? (now - before) / before : now ? 1 : 0
  return {
    share,
    worst: { x: worst.cell % across, y: Math.floor(worst.cell / across), levels: worst.levels },
    shift,
    holds: share <= MOVED_SHARE && Math.abs(shift) <= SHIFT_SHARE,
  }
}

/** The anchor's cells, the cells now and their difference four times over, side by side, each cell
 *  `scale` pixels wide: the picture a refusal writes. */
export function sideBySide(
  anchor: Uint8Array,
  cells: Uint8Array,
  [across, down]: Grid = ANCHOR_GRID,
  scale = 8,
) {
  const width = across * scale * 3 + scale * 2,
    height = down * scale
  const rgba = new Uint8Array(width * height * 4).fill(255)
  const panels = [anchor, cells, anchor.map((a, i) => Math.min(255, 4 * Math.abs(a - cells[i])))]
  panels.forEach((panel, k) => {
    const left = k * (across * scale + scale)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < across * scale; x++) {
        const cell = Math.floor(y / scale) * across + Math.floor(x / scale)
        const at = (y * width + left + x) * 4
        for (let c = 0; c < 3; c++) rgba[at + c] = panel[cell * 3 + c]
      }
  })
  return { width, height, rgba }
}
