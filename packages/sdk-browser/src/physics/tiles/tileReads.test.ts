// THE TILE READS AN UPDATE STARTS (`tileReads.ts`): by the bytes their restores will cost the
// worker's next step, not by their count — a city's thousands of small tiles come in a few updates,
// a large one alone —, nearest first, never more in flight than the cap.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SharedShapes } from '../sharedShapes.ts'
import type { TileShape } from './tilePlace.ts'
import { createTileReads, TILE_FETCHES, TILE_UPDATE_BYTES } from './tileReads.ts'

/** `count` tiles of `bytes` each, all let in by update 1, none restored nor read. */
const tiles = (count: number, bytes: number) =>
  Array.from(
    { length: count },
    (_, i) =>
      ({ url: `t${i}.bin`, bytes, kept: 1, handle: -1, read: null }) as unknown as TileShape,
  )

/** Shapes whose reads never land: what an update starts is what it asked. */
function asking() {
  const asked: string[] = []
  const shapes = {
    restored: (shape: TileShape) => (asked.push(shape.url), new Promise<boolean>(() => {})),
  } as unknown as SharedShapes
  return {
    asked,
    read: createTileReads(
      shapes,
      () => {},
      () => {},
    ),
  }
}

test('an update starts as many small tiles as their bytes allow, nearest first, more than a pair', () => {
  const { asked, read } = asking()
  const small = tiles(200, 4_096)
  read(small, 1)
  const fit = Math.min(TILE_FETCHES, Math.floor(TILE_UPDATE_BYTES / 4_096))
  assert.ok(fit > 2, 'the budget lets more than two small tiles in')
  assert.deepEqual(
    asked,
    small.slice(0, fit).map((shape) => shape.url),
  )
})

test('a tile larger than the budget still starts, alone, so no tile waits forever', () => {
  const { asked, read } = asking()
  const [large, next] = tiles(2, TILE_UPDATE_BYTES * 4)
  read([large, next], 1)
  assert.deepEqual(asked, [large.url])
})

test('the reads in flight never pass the cap, whatever the budget leaves', () => {
  const { asked, read } = asking()
  const tiny = tiles(TILE_FETCHES * 4, 1)
  read(tiny, 1)
  read(tiny.slice(asked.length), 1)
  assert.equal(asked.length, TILE_FETCHES)
})
