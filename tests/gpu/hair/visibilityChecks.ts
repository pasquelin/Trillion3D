// What the strands' visibility wrote, set against its closed form (`visibilityScenes.ts`) and against
// itself: the samples against the ribbons, the transmittance against the ribbons, and the tiles against
// the transmittance. The compaction, the materials and the surfaces are in `visibilityCompaction.ts`.
import { fromF32Bits } from '../../../packages/math/src/float/bits.ts'
import { dispatchGrid } from '../../../packages/sdk-browser/src/gpu/dispatch/grid.ts'
import {
  HAIR_DISPATCH_ARGS_WORDS,
  HAIR_DRAW_ARGS_WORDS,
  HAIR_SAMPLE_OFFSET_STEPS,
  HAIR_SAMPLE_OFFSETS,
  HAIR_TILE_FULL,
  HAIR_TILE_PARTIAL,
  HAIR_TILE_VERTICES,
} from '../../../packages/sdk-browser/src/modules/hair/kit.fixture.ts'
import {
  HAIR_TILE_ALL,
  HAIR_TILE_EDGE,
} from '../../../packages/sdk-browser/src/modules/hair/visibility/engine.ts'
import { sampleAt, tileSets, type Readbacks } from './visibilityReadbacks.ts'
import {
  FULL_COVERAGE,
  HEIGHT,
  SAMPLES,
  WIDTH,
  type ClosedForm,
  type Ribbon,
} from './visibilityScenes.ts'

/** The samples against the ribbons: each sample a ribbon covers (clear of its edges) holds that
 *  ribbon's identifier at its depth, any other holds none. `occluded` is an opaque surface in front. */
export function checkSamples(
  read: Readbacks,
  form: ClosedForm,
  ribbons: readonly Ribbon[],
  occluded: boolean,
) {
  const offsets = HAIR_SAMPLE_OFFSETS[SAMPLES]
  const found = { compared: 0, covered: 0, mismatches: 0, ids: 0, joints: 0, depthGap: 0 }
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++)
      for (let s = 0; s < SAMPLES; s++) {
        const sx = x + 0.5 + offsets[s]![0] / HAIR_SAMPLE_OFFSET_STEPS
        const sy = y + 0.5 + offsets[s]![1] / HAIR_SAMPLE_OFFSET_STEPS
        const hits = ribbons.map((ribbon) =>
          form.coverage(sx, sy, ribbon, form.halfWidth(ribbon, SAMPLES)),
        )
        if (!hits.every((hit) => hit.clear)) continue
        const held = sampleAt(read, (y * WIDTH + x) * SAMPLES + s)
        const expected = occluded ? undefined : ribbons[hits.findIndex((hit) => hit.covered)]
        const written = held.key !== 0
        found.compared++
        if (written !== (expected !== undefined)) found.mismatches++
        if (written && !hits.some((hit) => hit.covered)) found.joints++
        if (!written || !expected) continue
        found.covered++
        if (held.id !== expected.id) found.ids++
        found.depthGap = Math.max(found.depthGap, Math.abs(fromF32Bits(held.key) / form.depth - 1))
      }
  return found
}

/** The transmittance against the ribbons: the product of the shares the ribbons that cover a pixel's
 *  centre let through, 1 where none does or an opaque surface is in front. */
export function checkTransmittance(
  read: Readbacks,
  form: ClosedForm,
  ribbons: readonly Ribbon[],
  occluded: boolean,
) {
  const found = { compared: 0, touched: 0, gap: 0 }
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      let wanted = 1
      let clear = true
      for (const ribbon of ribbons) {
        const hit = form.coverage(x + 0.5, y + 0.5, ribbon, form.halfWidth(ribbon, 1))
        clear &&= hit.clear
        if (hit.covered && !occluded) wanted *= form.transmittance(ribbon)
      }
      if (!clear) continue
      const held = read.transmittance[y * WIDTH + x]!
      found.compared++
      found.gap = Math.max(found.gap, Math.abs(held - wanted))
      if (held < 1) found.touched++
    }
  return found
}

/** The list a tile belongs to by the transmittance over its pixels, as a tile outside the image counts
 *  for no strand; none for a tile with no strand. */
function listOfTile(read: Readbacks, tx: number, ty: number) {
  let full = true,
    partial = false
  for (let j = 0; j < HAIR_TILE_EDGE; j++)
    for (let i = 0; i < HAIR_TILE_EDGE; i++) {
      const x = tx * HAIR_TILE_EDGE + i,
        y = ty * HAIR_TILE_EDGE + j
      const t = x < WIDTH && y < HEIGHT ? read.transmittance[y * WIDTH + x]! : 2
      full &&= t <= 1 - FULL_COVERAGE
      partial ||= t < 1
    }
  return full ? HAIR_TILE_FULL : partial ? HAIR_TILE_PARTIAL : undefined
}

/** The tiles against the transmittance: each in the lists its pixels put it in, and no other; and the
 *  arguments of the draws and dispatches against the counts. */
export function checkTiles(read: Readbacks) {
  const sets = tileSets(read)
  let mismatches = 0
  for (let ty = 0; ty < read.tiles.y; ty++)
    for (let tx = 0; tx < read.tiles.x; tx++) {
      const list = listOfTile(read, tx, ty)
      const key = `${tx},${ty}`
      const lists = sets.flatMap((set, k) => (set.has(key) ? [k] : []))
      const wanted = list === undefined ? [] : [HAIR_TILE_ALL, list]
      if (lists.join() !== wanted.join()) mismatches++
    }
  const argsMatch = sets.every((_, list) => {
    const count = read.tileCounts[list]!
    const [x, y] = dispatchGrid(count)
    const at = list * HAIR_DISPATCH_ARGS_WORDS
    return (
      read.drawArgs[list * HAIR_DRAW_ARGS_WORDS] === HAIR_TILE_VERTICES &&
      read.drawArgs[list * HAIR_DRAW_ARGS_WORDS + 1] === count &&
      read.dispatchArgs[at] === x &&
      read.dispatchArgs[at + 1] === y &&
      read.dispatchArgs[at + 2] === 1
    )
  })
  return { mismatches, argsMatch }
}

/**
 * The samples of a strand that crosses the near plane, against no gap: the ribbon cut at the plane is
 * a convex quad on the screen, so along each row of samples (one sample position of a pixel row) the
 * samples it covers are one run. A crack between its two triangles is a sample left out inside a run,
 * a sample written twice none (a sample holds one strand). Also how many were covered, on how many
 * pixel rows, and the last of them (the nearest the cut).
 */
export function checkRuns(read: Readbacks) {
  const found = { covered: 0, rows: 0, lastRow: -1, gaps: 0 }
  for (let y = 0; y < HEIGHT; y++) {
    let rowCovered = false
    for (let s = 0; s < SAMPLES; s++) {
      let first = -1,
        last = -1,
        count = 0
      for (let x = 0; x < WIDTH; x++) {
        if (sampleAt(read, (y * WIDTH + x) * SAMPLES + s).key === 0) continue
        if (first < 0) first = x
        last = x
        count++
      }
      if (!count) continue
      rowCovered = true
      found.covered += count
      if (last - first + 1 !== count) found.gaps++
    }
    if (rowCovered) {
      found.rows++
      found.lastRow = y
    }
  }
  return found
}
