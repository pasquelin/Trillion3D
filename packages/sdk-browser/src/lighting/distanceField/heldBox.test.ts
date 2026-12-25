// The box that holds every placement the field was given (`holdPlacements`, `globalField.ts`), as the view block says it, and the march
// that ends past it (`globalTraceWgsl.ts`): a ray for the sky took a fifth of the march's steps out to the last clipmap's edge, where
// nothing stands. It meets what it met without the box, to the last bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { disposeDistanceFields } from './frame.ts'
import { rig } from './frameRig.fixture.ts'
import { GDF_VIEW } from './globalReadWgsl.ts'
import { march } from './globalTrace.fixture.ts'
import { build, type Vec3 } from './syntheticField.fixture.ts'

test('the view block holds the box of every placement the scene named, where one stood as where it went', async () => {
  // Three placements 10 m apart along x, each 2 m wide.
  const seen = rig(3)
  const box = () => {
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
  for (let k = 0; k < 4; k++) await seen.image()
  assert.deepEqual(box(), { known: 1, low: [-100, -100, -100], high: [2100, 100, 100] })
  ;(seen.roots[0].world.elements as Float32Array)[13] = 30
  worldMoved(seen.roots[0])
  await seen.image()
  assert.deepEqual(box(), { known: 1, low: [-100, -100, -100], high: [2100, 3100, 100] })
  disposeDistanceFields(seen.rt)
})

const RADIUS = 30
const ball = (p: Vec3) => Math.hypot(...p) - RADIUS
const EXTENTS = [140, 280, 560, 1120]
const corner = (r: number): Vec3 => [r, r, r]

test('a march meets what it met without the box, and ends past it where there is nothing to meet', () => {
  const open = build({ extents: EXTENTS, sdf: ball })
  const boxed = build({ extents: EXTENTS, sdf: ball, held: [corner(-RADIUS), corner(RADIUS)] })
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
  assert.ok(met > 20 && met < 380, `${met} met it`)
  assert.ok(steps < 0.85 * before, `${steps} steps against ${before}`)
})
