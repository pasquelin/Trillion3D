// The at-rest reading by region (`ghostReading.ts`), with no GPU: each region is held to what two
// worlds nothing moved differ by in it — the mover's high-contrast edge to its own spread, the flat
// room to its own —, so a mover pixel inside its edge's floor is no failure and a room pixel past
// the room's is one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { differingByRegion, floorsByRegion } from './ghostReading.ts'
import { MOVER, ROOM, WAKE } from './wake.ts'

/** Four pixels, RGBA, grey `levels` each. */
const image = (...levels: number[]) =>
  Uint8Array.from(levels.flatMap((level) => [level, level, level, 255]))

const REGIONS = Uint8Array.from([ROOM, ROOM, MOVER, WAKE])

test("each region's floor is the largest difference two still worlds show in it", () => {
  const floors = floorsByRegion(image(100, 102, 140, 90), image(100, 100, 130, 90), REGIONS)
  assert.deepEqual(floors, { room: 2, wake: 0, mover: 10, rim: 0 })
})

// Mutant: `differingByRegion` holding every region to the room's floor, red on the mover.
test("a pixel counts where it passes its own region's floor, not another's", () => {
  const floors = { room: 2, wake: 0, mover: 10, rim: 0 }
  const fresh = image(100, 100, 130, 90)
  const moved = image(100, 103, 138, 91)
  assert.deepEqual(differingByRegion(moved, fresh, REGIONS, floors), {
    room: 1,
    wake: 1,
    mover: 0,
    rim: 0,
  })
})
