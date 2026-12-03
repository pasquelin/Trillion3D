// The slacks the cull and the law hold their answers for, and the room `roomOf` leaves of them, up to where the
// answers turn: an eye's distance a few ulps to as far again from a verdict's turn (`wantsImprints`) or a bin's edge
// (`distanceBin`), and the eye anywhere within the room, the answer is the one held — what the arithmetic rounds at a
// turn is far inside the room's margin, so a slack needs no check of its ends.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_ATLAS_RULES } from '../../contracts/surfaceAtlasOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import {
  BIN_BASE_DISTANCE,
  DISTANCE_BINS,
  imprintLimits,
  distanceBin,
  viewerDistance,
} from './imprintResolution.ts'
import { roomOf } from './eyeTravel.ts'
import { binSlack } from './planMemo.ts'
import { verdictSlack, wantsImprints } from './placementCull.ts'
import { GROUP_FLAGS, createCulling } from './placementTable.ts'

const settings = {} as SettingValues<typeof SURFACE_ATLAS_RULES>
resolveSettingsInto(SURFACE_ATLAS_RULES, {}, settings)
const limits = imprintLimits(settings, false, 60000)

/** A distance `turn` moved toward the eye or away from it by a few ulps of it up to as much again, as often by each
 *  power of two between. */
const near = (random: () => number, turn: number) =>
  turn + (random() < 0.5 ? -1 : 1) * turn * 2 ** (-52 + random() * 52)

test('a verdict holds over the room of its slack, a hair from its turn too', () => {
  const random = lcgRandom(5)
  let held = 0
  // The row of one placement, written again for each.
  const { table } = createCulling()
  for (let k = 0; k < 100000; k++) {
    table.extents[0] = 5 + random() * 2000
    const emissive = random() < 0.2
    table.flags[0] =
      GROUP_FLAGS.placed | GROUP_FLAGS.opaqueOrMasked | (emissive ? GROUP_FLAGS.emissive : 0)
    const least = emissive ? 1 : limits.minResolution
    const turn = Math.min(
      limits.maxDistance,
      (limits.texelDensity * table.extents[0]) / (least - 0.01),
    )
    const distance = near(random, turn)
    table.distances[0] = distance
    const wants = wantsImprints(table, 0, distance, limits, false)
    const room = roomOf(verdictSlack(table, 0, wants, limits, false))
    if (!(room > 0)) continue
    held++
    for (const at of [distance + room, Math.max(distance - room, 0)])
      assert.equal(wantsImprints(table, 0, at, limits, false), wants, `${distance} moved to ${at}`)
  }
  assert.ok(held > 50000, `${held} verdicts held near their turn`)
})

test('a request keeps its bin over the room of its slack, a hair from an edge too', () => {
  const random = lcgRandom(9)
  let held = 0
  for (let k = 0; k < 100000; k++) {
    const push = random() < 0.5 ? 0 : random() * 3000
    const bin = 1 + Math.floor(random() * (DISTANCE_BINS - 1))
    const edge = BIN_BASE_DISTANCE + 2 ** (random() < 0.5 ? bin : bin + 1)
    const distance = viewerDistance(near(random, edge) - push)
    const at = distanceBin(distance + push)
    const room = roomOf(binSlack(distance, push, at, Infinity))
    if (!(room > 0)) continue
    held++
    for (const moved of [distance + room, viewerDistance(distance - room)])
      assert.equal(distanceBin(moved + push), at, `${distance} + ${push} moved to ${moved}`)
  }
  assert.ok(held > 30000, `${held} requests held near an edge`)
})
