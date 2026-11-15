// A reflection of what moves by itself (`temporalPixel`, run in JavaScript by `shaderRun`): whatever the lobe whose hit is read, a hit
// the screen shows moving is followed — its history read where its image stood —, and a history that reflected a mover is kept only so
// read: the surface's, which follows the road, not the car, never stands for it, and where the mover's reflection left the pixel
// neither is kept — no trail behind a wheel. What the history is told it reflected is written beside its count (`historyMover`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { type Stored, temporalPixelOf } from './temporalPixel.fixture.ts'
import { orthoView, runScope } from './temporalRun.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'

/** The depth of the road, a plane z = 0 facing +z, in the last view. */
const ROAD = 10

/** A history texel as the stand-ins tell it: its light (in red), whether it holds, its moment, its count, its depth, whether what it
 *  reflected moved by itself. */
type Texel = [number, number, number, number, number, boolean]

/** How the pixel runs: its hit's motion (`temporalHitMotion`: known, its image's shift, whether it was followed), the history every
 *  texel holds (`texel`), the texels loaded (`loads`), whether its resolved light is, in part, a mover's (`fresh`, `freshMoves`), and
 *  its lobe's roughness (`rough`, 0.2 where unsaid). */
interface Run {
  motion: { known: boolean; shift: number[]; moves: boolean }
  texel: (x: number) => Texel
  loads?: number[][]
  fresh?: boolean
  rough?: number
}

/** What the pixel (20, 10) of a lobe of roughness `rough` stores — its hit read where the lobe is narrow, traced at full resolution, its
 *  resolved light 0.5 in red, its ray's hit 20 m on, the setting twelve images, the window 0.5 ± 0.1. */
function stored({ motion, texel, loads = [], fresh = false, rough = 0.2 }: Run): Stored {
  const HISTORY = {}
  return temporalPixelOf(rough, {
    ...runScope(HISTORY, orthoView(false, ROAD)),
    textureLoad: (texture: object, at: number[]) =>
      texture === HISTORY ? (loads.push([at[0]!, at[1]!]), texel(at[0]!)) : [0, 0, 0, 0],
    historyMover: (t: Texel) => t[5],
    freshHit: () => 20,
    freshMoves: () => fresh,
    temporalHitMotion: () => motion,
    temporalWindow: () => ({
      centre: [0.5, 0, 0],
      extent: [0.1, 0.1, 0.1],
      low: [0.4, -0.1, -0.1],
      high: [0.6, 0.1, 0.1],
    }),
  })
}

const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} against ${b}`)
/** A texel of eleven images at the road's depth, its light `light`, the mover's reflection where `mover`. */
const held = (light: number, mover: boolean): Texel => [light, 1, 0, 11, ROAD, mover]
const STILL = { known: true, shift: [0, 0, 0], moves: false }
/** The car moved half a metre to the right since the last image: its reflection's image half a metre to the left of a still one's. */
const DRIVEN = { known: true, shift: [0.5, 0, 0], moves: true }

test('a rough lobe’s hit that moves by itself is followed: its history read where its image stood, kept though it reflected the mover; the road’s own, which reflected the car where it stood, dropped', () => {
  // Texel (16, 10) holds the car's reflection where it stood, 0.45; the pixel's own (20, 10) the car's other part, 0.9.
  const loads: number[][] = []
  const pixel = stored({ motion: DRIVEN, texel: (x) => held(x === 16 ? 0.45 : 0.9, true), loads })
  assert.deepEqual(loads[0], [16, 10], 'the hit read where its image stood')
  // The hit's history alone, inside the window: its eleven images and this one.
  assert.equal(pixel.count, 12)
  near(pixel.light[0]!, 0.45 + (0.5 - 0.45) / 12, 'the followed history')
  assert.equal(pixel.mover, true, 'it tells the next image it reflects a mover')
})

test('where a mover’s reflection left the pixel — its hit now still —, no history that reflected the mover is kept: the fresh light, no trail', () => {
  // The wheel's dark reflection, 0.45, in the pixel's own texel; this image's hit is the still road behind it.
  const trail = stored({ motion: STILL, texel: () => held(0.45, true) })
  assert.equal(trail.count, 0)
  near(trail.light[0]!, 0.5, 'the image’s own light')
  assert.equal(trail.mover, false)
  // The same history, nothing of it a mover's: kept, its eleven images and this one, as before.
  const still = stored({ motion: STILL, texel: () => held(0.45, false) })
  assert.equal(still.count, 12)
  near(still.light[0]!, 0.45 + (0.5 - 0.45) / 12, 'kept')
})

test('a pixel whose own ray met the still road but whose resolved light borrows the car’s from its neighbours’ rays tells its history it reflects a mover: the next image, the car gone, keeps none of it', () => {
  // The car's reflection was in the pixel's history and is still in its light this image, by its neighbours' rays: kept, a mover's.
  const borrowing = stored({ motion: STILL, texel: () => held(0.45, true), fresh: true })
  assert.equal(borrowing.mover, true, 'it tells the next image it reflects a mover')
  assert.ok(
    borrowing.count > 0,
    'the history it reflected the car in is kept while the car’s light is in the pixel',
  )
  // Its own ray alone, a still road: told no mover, the car's light it carries would be kept once the car had left (the trail).
  assert.equal(stored({ motion: STILL, texel: () => held(0.45, false) }).mover, false)
})

test('a lobe too rough to read its hit’s history (its dominant-direction factor under ½) tells its history it reflects a mover where its resolved light is a mover’s: the next image, the mover gone, keeps none of it', () => {
  // Roughness 0.7: s·(√s + r) = 0.3 · (0.548 + 0.7) = 0.374, its surface's history alone read.
  const rough = 0.7
  const lit = stored({ motion: STILL, texel: () => held(0.45, false), fresh: true, rough })
  assert.deepEqual([lit.count, lit.mover], [12, true], 'kept, and told it reflects a mover')
  const left = stored({ motion: STILL, texel: () => held(0.45, true), rough })
  assert.deepEqual([left.count, left.mover], [0, false], 'the mover’s light gone: none kept')
  near(left.light[0]!, 0.5, 'the image’s own light')
})

test('a hit followed onto texels that reflected no mover keeps them; one whose motion is not known keeps the history it reads as before', () => {
  // The car just came into the reflection: where its image stood the road reflected the sky, no mover.
  assert.equal(stored({ motion: DRIVEN, texel: () => held(0.45, false) }).count, 12)
  // Off the screen or hidden: not known, not followed — the history as it was, none of it a mover's.
  const unknown = { known: false, shift: [0, 0, 0], moves: false }
  const kept = stored({ motion: unknown, texel: () => held(0.45, false) })
  assert.deepEqual([kept.count, kept.mover], [12, false])
})

test('a history texel holds whether what it reflected moves by itself in its count’s sign bit, the count read whole beside it, and the images it stood settled in its high half, held at 65535', () => {
  const texels = shaderRun<{
    historyPack: (
      r: number[],
      depth: number,
      moment: number,
      count: number,
      mover: boolean,
      settled: number,
    ) => number[]
    historyCount: (t: number[]) => number
    historyMover: (t: number[]) => boolean
    historySettled: (t: number[]) => number
  }>(
    wgslModule(REFLECTION_TEXEL_WGSL),
    ['historyPack', 'historyCount', 'historyMover', 'historySettled'],
    {},
  )
  for (const mover of [false, true])
    for (const [count, settled, read] of [
      [7.25, 0, 0],
      [96, 71, 71],
      [255.5, 1e6, 65535],
    ]) {
      const t = texels.historyPack([1, 1, 1], 10, 0.5, count!, mover, settled!)
      assert.deepEqual(
        [texels.historyCount(t), texels.historyMover(t), texels.historySettled(t)],
        [count, mover, read],
        `${mover} ${count}`,
      )
    }
})
