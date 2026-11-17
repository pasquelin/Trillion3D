// A body in a medium (`ragdollActs.h` law 16), the world's water staged for it, measured as a
// person's on the test humanoid: afloat, the swimmer's own strokes carry it — an even stroke, a body
// that never learnt, goes nowhere —, and treading water it is a little heavier than it keeps its head
// out where one that never learnt, or one worn out, sinks under; in mud it lifts its feet high out of
// it, and held past what its legs pull it goes no farther nor lifts a foot out of it to stand on the
// other; on a trampoline, trained, it bounces again
// and again upright, higher as it is asked higher, and asked none it lands and stands on the bed.
// Each row's proof first (`MEDIA_PROOFS`). Lengths in metres, a frame one fixed step; its front -z,
// its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { block, centreOf, HUMANOID, lowestOf, statusOf } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'
import { goes, prove } from './ragdollBehaviourProof.fixture.ts'
import { tilts } from './ragdollBehaviourProofLanding.fixture.ts'
import { HELD, MEDIA_PROOFS } from './ragdollBehaviourProofsMedia.fixture.ts'
import { seen, staged, type Seen } from './ragdollBehaviourStand.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

prove(MEDIA_PROOFS)

/** How long it treads water, and the last of it its head is read over, s. */
const TREAD = 10
const LAST = 4
/** Water a little lighter than the body — its lungs emptied —: it sinks unless it swims. */
const HEAVY = 0.98

/**
 * The body in `buoyancy`'s scene, its water staged `lift` times as dense as it — its surface 1.2
 * heights over its soles —, asked to swim with no way — to tread water — as well as `skill` says,
 * `first` asked of it before: how high its head's centre stands over the surface over its last
 * `LAST` seconds, m.
 */
async function treading(skill: number, lift: number, first?: (ragdoll: Ragdoll) => void) {
  const row = ragdollBehaviour('buoyancy')
  const water = { kind: 'water', up: 1.2, lift } as const
  const { world, ragdoll } = await staged({ ...row, needs: [{ kind: 'floor' }, water] })
  const surface = world.water.surface(0, 0)!
  ragdoll.tuning = { swim: { skill } }
  first?.(ragdoll)
  ragdoll.act('swim', {})
  const head = rankOf(ragdoll, 'head')
  const over: number[] = []
  for (let f = 0; f < frames(TREAD); f++) {
    world.run(1)
    over.push(centreOf(ragdoll, head).y - surface)
  }
  return mean(over.slice(-frames(LAST)))
}

test('treading water, a swimmer keeps its head over the water; one that never learnt struggles under and sinks, and so does the swimmer worn out', async (t) => {
  const swimmer = await treading(1, HEAVY)
  const untaught = await treading(0, HEAVY)
  const worn = await treading(1, HEAVY, (ragdoll) => ragdoll.act('fatigue', { value: 1 }))
  t.diagnostic(
    `its head over the water: ${n(swimmer)} m, untaught ${n(untaught)}, worn out ${n(worn)}`,
  )
  // Its head's centre near the surface or over it: its mouth out to breathe.
  assert.ok(swimmer > -0.1, `the swimmer's head stays up: ${n(swimmer)} m`)
  assert.ok(untaught < swimmer - 0.3, `the untaught body sank under: ${n(untaught)} m`)
  assert.ok(worn < swimmer - 0.15, `worn out, it kept up less: ${n(worn)} m`)
})

/** How far under the surface a floating head's centre may stand, m: its face at it. */
const AWASH = 0.3

// The module evens its parts' masses along its chains — a forearm thrice its flesh, the chest half
// —: borne by those, its arms sink like stone, its chest and pelvis float and it turns over, head
// down; borne as its flesh, its chest — the lightest of its trunk — floats over its pelvis.
test('the world’s water bears each part as its flesh: limp in water a little denser than it, it floats chest up, its head at the surface', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('buoyancy'))
  const surface = world.water.surface(0, 0)!
  ragdoll.mode = 'limp'
  world.run(frames(6))
  const [chest, head] = (['chest', 'head'] as const).map(
    (role) => centreOf(ragdoll, rankOf(ragdoll, role)).y,
  )
  const pelvis = centreOf(ragdoll, 0).y
  const told = `its chest ${n(chest)} m, its pelvis ${n(pelvis)} m, its head ${n(head - surface)} m from the surface`
  assert.ok(chest > pelvis, `its chest over its pelvis: ${told}`)
  assert.ok(head > surface - AWASH, `its head at the surface: ${told}`)
})

/** How far over the floor its soles must have risen, left alone in water denser than it, m: off its
 *  feet, its weight borne. */
const BORNE = 0.1

test('left alone in water over its head a little denser than it, it is borne up off its feet all the same: its balance lost, its fall’s reflexes take it', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('buoyancy'))
  const told = heard(ragdoll)
  const calves = [rankOf(ragdoll, 'calf', -1), rankOf(ragdoll, 'calf', 1)]
  const soles = () => minOf(calves.map((k) => lowestOf(ragdoll, k)))
  const from = soles()
  world.run(frames(3))
  const rose = soles() - from
  assert.ok(rose >= BORNE, `its soles rose ${n(rose)} m off the floor`)
  assert.ok(
    told.includes('lostBalance'),
    `its balance lost: it told ${told.join(', ') || 'nothing'}`,
  )
})

test('an even stroke — a body that never learnt — carries it nowhere: what carries a swimmer is the drag of its own limbs, pulled fast and brought back slow', async (t) => {
  const [trained, even] = [await seen('swim', {}), await seen('swim', { skill: 0 })]
  const [went, stayed] = [goes('pelvis').of(trained), goes('pelvis').of(even)]
  t.diagnostic(`swum ${n(went)} m, its strokes even ${n(stayed)} m`)
  assert.ok(stayed < 0.6, `even strokes went nowhere: ${n(stayed)} m`)
  assert.ok(went > stayed + 1.5, `its own strokes carried it: ${n(went)} m`)
})

/** The highest either calf's centre rose from the `from`th second of `s` on, m: in the pool by then. */
function calvesTop(s: Seen, from: number) {
  const calves = [rankOf(s.ragdoll, 'calf', -1), rankOf(s.ragdoll, 'calf', 1)]
  return maxOf(s.frames.slice(frames(from)).map((f) => Math.max(f[calves[0]].y, f[calves[1]].y)))
}

test('wading in mud, it lifts its feet out of it, higher than the same walk unwading; held past what its legs pull, it goes no farther', async (t) => {
  const [mud, unwading] = [await seen('mud', {}), await seen('mud', { wade: 0 })]
  const stuck = await seen('mud', HELD)
  const [high, low] = [calvesTop(mud, 3), calvesTop(unwading, 3)]
  const [went, held] = [goes('pelvis').of(mud), goes('pelvis').of(stuck)]
  t.diagnostic(
    `calves up to ${n(high)} m wading, ${n(low)} unwading; went ${n(went)} m, held ${n(held)}`,
  )
  // Its foot lifted over the surface, some 0.3 m over the pool's floor and more.
  assert.ok(high > low + 0.1, `its feet lifted out of the mud: ${n(high)} m, ${n(low)} unwading`)
  assert.ok(
    held < went - 0.3,
    `held past what its legs pull, it stays: ${n(held)} m, ${n(went)} free`,
  )
})

test('wading in mud asked to lift no foot (`step.lift` 0), it wades on as it steps: its ragdoll kept in the world, every part where a body can be', async () => {
  const row = ragdollBehaviour('mud')
  const { world, ragdoll, id } = await staged(row)
  ragdoll.tuning = { step: { lift: 0 } }
  ragdoll.show('mud')
  world.run(frames(row.within))
  // A part gone astray takes the ragdoll out of the world: no record of it then.
  assert.ok(statusOf(world, id) !== null, 'its ragdoll still in the world')
})

/** How far a foot the mud holds may rise as the body above it shifts, m: a foot lifted out of it
 *  rises its knee's lift, some 0.2 m. */
const STIRS = 0.08

test('held in mud past what its legs pull, asked to stand on its right leg, its left foot stays in the mud', async () => {
  const row = ragdollBehaviour('mud')
  const { world, ragdoll } = await staged(row)
  ragdoll.show('mud', HELD)
  world.run(frames(row.within))
  const calf = rankOf(ragdoll, 'calf', -1)
  const was = centreOf(ragdoll, calf).y
  let rose = 0
  ragdoll.act('oneLeg', { side: 1 })
  world.run(frames(2), () => void (rose = Math.max(rose, centreOf(ragdoll, calf).y - was)))
  assert.ok(rose < STIRS, `its left foot, held in the mud, rose ${n(rose)} m out of it`)
})

/** A crate's side, m, and its mass, kg: a little denser than water. */
const CRATE = 0.3
const CRATE_MASS = 30

test('the mud is the world’s: a crate let into it sinks in no deeper than its yield holds it, where the same crate in water sinks to the floor', async (t) => {
  const depth = async (mud: boolean) => {
    const { world, id } = await staged(ragdollBehaviour('mud'))
    const need = ragdollBehaviour('mud').needs.find((each) => each.kind === 'mud')
    assert.ok(need?.kind === 'mud', 'the mud row has its pool')
    const top = need.height * HUMANOID.height
    world.water.set(
      {
        waves: [],
        level: top,
        density: 1000,
        ...(mud && { yield: need.yield, suction: need.suction }),
      },
      0,
    )
    // In the pool, a step ahead of its edge, its bottom just over the surface.
    const crate = block(world, [CRATE, CRATE, CRATE], [0, top + CRATE / 2 + 0.02, -1.2], CRATE_MASS)
    world.touch()
    const run = reader(world, id, [crate])
    run.run(frames(3))
    return top - (run.poses[0].position.y - CRATE / 2)
  }
  const [inMud, inWater] = [await depth(true), await depth(false)]
  t.diagnostic(`its bottom ${n(inMud)} m under the mud, ${n(inWater)} m under water`)
  assert.ok(
    inMud < inWater - 0.05,
    `held up by the mud's yield: ${n(inMud)} m, ${n(inWater)} m in water`,
  )
})

/** How far its pelvis must fall back before a top it rose to counts, m: no tremble of the bed. */
const DIP = 0.05

/** The heights its pelvis rose to over `s`, each before it came down `DIP` again, m — the first,
 *  the height it was let go from. */
function tops(s: Seen) {
  const found: number[] = []
  let [high, low, rising] = [-Infinity, Infinity, true]
  for (const f of s.frames) {
    const y = f[0].y
    if (rising) {
      high = Math.max(high, y)
      if (y >= high - DIP) continue
      found.push(high)
      rising = false
      low = y
    } else {
      low = Math.min(low, y)
      if (y <= low + DIP) continue
      rising = true
      high = y
    }
  }
  return found
}

test('trained on a trampoline, it bounces again and again upright, higher as it is asked higher; asked none, it lands and stands on the bed', async (t) => {
  const [low, high] = [
    await seen('trampoline', { height: 0.05 }),
    await seen('trampoline', { height: 0.3 }),
  ]
  const still = await seen('trampoline', { height: 0 })
  const [lows, highs] = [tops(low), tops(high)]
  const last = (list: readonly number[]) => mean(list.slice(-2))
  t.diagnostic(
    `tops ${lows.map((y) => n(y, 2)).join(', ')} m asked low, ${highs.map((y) => n(y, 2)).join(', ')} asked high`,
  )
  assert.ok(highs.length >= 4, `let go, then three bounces and more: ${highs.length - 1}`)
  assert.ok(tilts.of(high) < 0.5, `upright through them: ${n(tilts.of(high))} rad`)
  assert.ok(
    last(highs) > last(lows) + 0.1,
    `higher asked higher: ${n(last(highs))} m, ${n(last(lows))} m`,
  )
  assert.ok(still.ragdoll.is('standing'), 'asked none, it stands on the bed')
})

test('bouncing on the bed upright, it never reads fallen at the bottom of a bounce, however far under its model its root goes', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('trampoline'))
  ragdoll.show('trampoline', { height: 0.3 })
  // Its first second: let go over the bed, it lands.
  let [fallen, low] = [0, Infinity]
  for (let f = 0; f < frames(5); f++) {
    world.run(1)
    if (f < frames(1)) continue
    low = Math.min(low, ragdoll.parts[0].position.y)
    if (ragdoll.is('fallen')) fallen++
  }
  assert.equal(fallen, 0, `it read fallen ${fallen} frames, its pelvis down to ${n(low)} m`)
})
