// The box that holds every placement the field was given (`heldBox.ts`), as the view block says it, and the march
// that ends past it (`globalTraceWgsl.ts`): a ray for the sky took a fifth of the march's steps out to the last clipmap's edge, where
// nothing stands. It meets what it met without the box, to the last bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { disposeDistanceFields } from './frame.ts'
import { rig } from './frameRig.fixture.ts'
import { GDF_VIEW } from './globalReadWgsl.ts'
import { holdPlacements, holdStanding, type HeldBox } from './heldBox.ts'
import { march } from './globalTrace.fixture.ts'
import { build, type Vec3 } from './syntheticField.fixture.ts'

/** The box the last image's view block says, `known` over 0 where it says one. */
function boxOf(seen: ReturnType<typeof rig>) {
  const last = seen.gpu.writes.findLast(
    ({ buffer }) => buffer.label === 'Trillion3D world field view',
  )!
  const words = new Float32Array(last.data as ArrayBuffer | Uint8Array<ArrayBuffer> as never)
  const { heldLow: low, heldHigh: high } = GDF_VIEW.at
  return {
    known: words[low + 3],
    low: [...words.slice(low, low + 3)],
    high: [...words.slice(high, high + 3)],
  }
}

/** The next image, at a frame of its own: the field plans its clipmaps once a frame. */
const next = (seen: ReturnType<typeof rig>) => {
  ;(seen.rt.run as { frame: number }).frame++
  return seen.image()
}

/** Three placements 10 m apart along x, each 2 m wide, and the box of them. */
const LOW = [-100, -100, -100]
const THREE = { known: 1, low: LOW, high: [2100, 100, 100] }
async function threePlaced() {
  const seen = rig(3)
  for (let k = 0; k < 4; k++) await next(seen)
  assert.deepEqual(boxOf(seen), THREE)
  return seen
}

/** Asks that the next image composites every clipmap whole. */
const wholeNext = (seen: ReturnType<typeof rig>) =>
  Object.assign(seen.rt.context, { worldFieldForceUpdateOnce: true })

test('the view block holds the box of every placement the scene named, where one stood as where it went, until every clipmap is composited whole', async () => {
  const seen = await threePlaced()
  ;(seen.roots[0].world.elements as Float64Array)[13] = 30
  worldMoved(seen.roots[0])
  await next(seen)
  assert.deepEqual(boxOf(seen), { known: 1, low: LOW, high: [2100, 3100, 100] })
  ;(seen.roots[0].world.elements as Float64Array)[13] = 0
  worldMoved(seen.roots[0])
  await next(seen)
  assert.deepEqual(boxOf(seen), { known: 1, low: LOW, high: [2100, 3100, 100] })
  wholeNext(seen)
  await next(seen)
  assert.deepEqual(boxOf(seen), THREE)
  disposeDistanceFields(seen.rt)
})

test('a placement that left stays in the box, what the field still holds of it, until every clipmap is composited whole', async () => {
  const seen = await threePlaced()
  seen.roots.pop()
  for (let k = 0; k < 4; k++) {
    await next(seen)
    assert.deepEqual(boxOf(seen), THREE)
  }
  wholeNext(seen)
  await next(seen)
  assert.deepEqual(boxOf(seen), { known: 1, low: LOW, high: [1100, 100, 100] })
  disposeDistanceFields(seen.rt)
})

test('a scene emptied has no box, and one filled again has the box of what fills it alone', async () => {
  const seen = await threePlaced()
  const [first] = seen.roots.splice(0)
  await next(seen)
  assert.equal(boxOf(seen).known, 0)
  ;(first.world.elements as Float64Array)[13] = 30
  worldMoved(first)
  seen.roots.push(first)
  await next(seen)
  assert.deepEqual(boxOf(seen), { known: 1, low: [-100, 2900, -100], high: [100, 3100, 100] })
  disposeDistanceFields(seen.rt)
})

test('the box is taken again only where a region was named since: images composited whole that name none walk no placement', () => {
  let walked = 0
  const placed = { box: Float64Array.of(0, 0, 0, 1, 1, 1) }
  const placements = [placed, placed].map(({ box }) => ({
    get box() {
      walked++
      return box
    },
  }))
  const held: HeldBox = { box: undefined, grew: false }
  holdPlacements(held, { modified: [[], [0, 0, 0, 9, 9, 9]], objects: 2 })
  holdStanding(held, { placements })
  assert.deepEqual([...held.box!], [0, 0, 0, 1, 1, 1])
  assert.equal(walked, 2)
  for (let k = 0; k < 3; k++) {
    holdPlacements(held, { modified: [[], []], objects: 2 })
    holdStanding(held, { placements })
  }
  assert.equal(walked, 2)
})

const RADIUS = 30
const ball = (p: Vec3) => Math.hypot(...p) - RADIUS
const EXTENTS = [140, 280, 560, 1120]
const corner = (r: number): Vec3 => [r, r, r]

/** Marches 400 rays with and without the box, the surfaces expanded by `expand`, each to the same answer: the steps of each and
 *  how many met. */
function compared(expand?: readonly [number, number]) {
  // Every page is one only two-sided meshes reach where that is the scale made large.
  const flagged = () => !!expand && expand[1] > expand[0]
  const open = build({ extents: EXTENTS, sdf: ball, expand, flagged })
  const held = [corner(-RADIUS), corner(RADIUS)] as const
  const boxed = build({ extents: EXTENTS, sdf: ball, expand, flagged, held })
  let steps = 0
  let before = 0
  let met = 0
  for (let k = 0; k < 400; k++) {
    // From about the ball, some to it, some past it, some away.
    const start: Vec3 = [90 * Math.cos(k), 40 * Math.sin(3 * k), 90 * Math.sin(k)]
    // One in three aims by the ball, near its edge or its middle; the others go all ways.
    const turn = k * 2.399963
    const up = 1 - (2 * (k + 0.5)) / 400
    const out = Math.sqrt(1 - up * up)
    const way: Vec3 = [out * Math.cos(turn), up, out * Math.sin(turn)]
    const aimed = way.map((w, a) => (k % 3 ? w : 1.2 * RADIUS * w - start[a])) as Vec3
    const long = Math.hypot(...aimed)
    const dir = aimed.map((d) => d / long) as Vec3
    const was = march(open, start, dir, 4000)
    const now = march(boxed, start, dir, 4000)
    assert.deepEqual([now.hitTime, now.clipmap, now.expand], [was.hitTime, was.clipmap, was.expand])
    assert.ok(now.steps <= was.steps)
    steps += now.steps
    before += was.steps
    met += +(was.hitTime >= 0)
  }
  return { steps, before, met }
}

test('a march meets what it met without the box, and ends past it where there is nothing to meet', () => {
  const { steps, before, met } = compared()
  assert.ok(met > 20 && met < 380, `${met} met it`)
  assert.ok(steps < 0.85 * before, `${steps} steps against ${before}`)
})

test('a surface the settings expand far past the reach of a page is met as without the box', () => {
  for (const expand of [
    [24, 0.6],
    [1, 24],
    [24, 24],
  ] as const)
    assert.ok(compared(expand).met > 20)
})
