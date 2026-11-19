// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and raised onto what lies under it — a slab under the
// whole of it, of several thicknesses, or a board under its hand —, its targets held still, reads
// of its ground once it has risen: nothing. Read again from where it stands, the ground it stands
// on asks the lift it stands at to what its sweep can tell (`untold`), which is no change, however
// that reading rounds; and it stands where it rose. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { block, centreOf, lowestOf, type World } from './ragdollBehaviour.fixture.ts'
import { HAND, laidArm, runOn, setOnGround } from './ragdollGetUpGroundArm.fixture.ts'
import { capsuleNow, castsOf, mm } from './ragdollGetUpGround.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

/** The slabs laid under the whole arm, m thick: none a float holds exactly, each reading of their
 *  top rounding its own way; from a few millimetres over its upper arm's lowest point (5 mm up) to
 *  past its forearm's (15 mm up), all under the tops of both. */
const SLABS = [0.013, 0.017, 0.03, 0.043, 0.051]

/** A board under the hand, m thick: over its forearm's lowest point, under its top. */
const BOARD = 0.05

/** The steps its rise takes once set on its ground: the one its drive comes with — its ground
 *  read, the arm raised onto it, its parts moved there — and the next, which stops them there and
 *  reads its ground again from where it now stands (`Rig::moving`'s two): the last that reads. */
const RISE = 2

/** The steps it is watched over once risen. */
const WATCHED = 30

/** How far apart along up two readings of one ground may lie, m (`untold`): the library's collision
 *  tolerance a cast meets a surface within, 0.1 mm, over how much ground looks up at the least,
 *  √½. Its lift kept, its root moves by none of it. */
const UNTOLD = 1e-4 / Math.SQRT1_2

/** Micrometres of `metres`, as a failure tells them. */
const microns = (metres: number) => (metres * 1e6).toFixed(1)

/** Lays a static ground under the arm of `ragdoll` as it lies, in `world`: its top's height, m. */
type Lay = (world: World, ragdoll: Ragdoll) => number

/** A slab `thick` thick under the whole arm, a metre square, centred under the middle of its two
 *  parts. */
const slab =
  (thick: number): Lay =>
  (world, ragdoll) => {
    const middle = centreOf(ragdoll, 0).lerp(centreOf(ragdoll, HAND), 0.5)
    block(world, [1, thick, 1], [middle.x, thick / 2, middle.z])
    return thick
  }

/** A board `BOARD` thick under the whole of the hand as it lies, reaching past it every way as far
 *  as it is thick: the hand comes down on its top, not on its edge. */
const board: Lay = (world, ragdoll) => {
  const { centre, line, halfHeight, radius } = capsuleNow(ragdoll, HAND)
  const side = (along: number) => 2 * (Math.abs(along) * halfHeight + radius + BOARD)
  block(world, [side(line.x), BOARD, side(line.z)], [centre.x, BOARD / 2, centre.z])
  return BOARD
}

/** Runs `world` `frames` frames of one step each on from `bodies`: the casts its module made over
 *  them (`castsOf`), and the lowest and highest its root stood at, m (`runOn`). */
function watch(world: World, bodies: Float32Array, frames: number) {
  const casts = castsOf(world)
  const before = casts()
  let [now, low, high] = [bodies, Infinity, -Infinity]
  for (let f = 0; f < frames; f++) {
    now = runOn(world, 1, now)!
    low = Math.min(low, now[1])
    high = Math.max(high, now[1])
  }
  return { casts: casts() - before, low, high }
}

/** The arm of `laidArm`, `lay` laying `what` under it, set on its ground, its targets held still:
 *  risen onto it within `RISE` steps — over more than half the way from its lowest point to that
 *  ground's top —, it reads its ground no more over the `WATCHED` steps after, and stands where it
 *  rose, neither sinking nor creeping by more than its sweep can tell (`UNTOLD`). */
async function restsOn(what: string, lay: Lay) {
  const { world, ragdoll, arm, pose } = await laidArm()
  const lowest = minOf(ragdoll.parts.map((_, k) => lowestOf(ragdoll, k)))
  const top = lay(world, ragdoll)
  setOnGround(world, arm)
  const risen = runOn(world, RISE)
  assert.ok(risen, `on ${what}: its bodies are written, set on its ground`)
  const rose = risen[1] - pose[1]
  assert.ok(rose > (top - lowest) / 2, `on ${what}: it rose ${mm(rose)} mm, not onto it`)
  const { casts, low, high } = watch(world, risen, WATCHED)
  assert.equal(casts, 0, `on ${what}, risen, its targets still: casts over ${WATCHED} steps`)
  const [sank, crept] = [risen[1] - low, high - risen[1]]
  assert.ok(sank <= UNTOLD, `on ${what}: its root sank ${microns(sank)} µm from where it rose`)
  assert.ok(
    crept <= UNTOLD,
    `on ${what}: its root crept ${microns(crept)} µm up from where it rose`,
  )
}

for (const thick of SLABS)
  test(`raised onto a slab ${mm(thick)} mm thick under the whole arm, its targets still: from ${RISE} steps after it is set on its ground on, no cast over ${WATCHED} steps, its root where it rose`, async () => {
    await restsOn(`a slab ${mm(thick)} mm thick`, slab(thick))
  })

test(`raised onto a board under its hand, its targets still: from ${RISE} steps after it is set on its ground on, no cast over ${WATCHED} steps, its root where it rose`, async () => {
  await restsOn('a board under its hand', board)
})
