// A drawn blade's record run on the processor (`seedWgsl.ts`, its twin `seed.ts`): its root, its
// words and the ground under it in one word, the normal within 0.06° and the weight to a 255th.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  BLADE_SEED_WGSL,
  BLADE_NORMAL_BITS,
  BLADE_RECORD_BYTES,
  bladeGroundWordWgsl,
} from './seedWgsl.ts'
import { BLADE_DRAW_WGSL, bladeGroundOfWgsl } from './bladeWgsl.ts'
import { bladeGroundOf } from './blade.ts'
import { BLADE_RECORDS_MOST, bladeGroundWord } from './seed.ts'
import { variety, valuesAt } from './seed.fixture.ts'

test("a drawn blade's record: its root, its words, and the ground under it, six words with no gap", () => {
  assert.equal(BLADE_RECORD_BYTES, 24)
  const text = BLADE_SEED_WGSL
  assert.match(
    text,
    /struct BladeRecord\{rootX:f32,rootZ:f32,packed:u32,tint:u32,ground:f32,normalWeight:u32,?\}/,
  )
  assert.match(
    text,
    /record=BladeRecord\(s\.root\.x,s\.root\.z,s\.packed,bladeTint\(s\),s\.root\.y,bladeGroundWord\(s\.normal,s\.weight\)\);/,
  )
  // The raster reads the ground from it, never the clipmap.
  assert.doesNotMatch(BLADE_DRAW_WGSL, /groundAt\(/)
  assert.match(String(BLADE_DRAW_WGSL), /let ground=bladeGroundOf\(r\.normalWeight\);/)
  // The most records a variety's ranges ask fit WebGPU's least storage binding, 128 MiB.
  assert.ok(
    BLADE_RECORD_BYTES * BLADE_RECORDS_MOST <= 2 ** 27,
    `${BLADE_RECORD_BYTES * BLADE_RECORDS_MOST} bytes`,
  )
})

/** Unit normals over the whole sphere, a Fibonacci spiral of `count`, and those about the poles,
 *  the equator and the octahedron's folds. */
function normals(count: number) {
  const all: number[][] = []
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count,
      r = Math.sqrt(1 - y * y),
      a = i * 2.399963229728653
    all.push([r * Math.cos(a), y, r * Math.sin(a)])
  }
  for (const v of [
    [0, 1, 0],
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, -1],
    [0.6, 0, 0.8],
    [0.3, 0.5, -0.2],
  ])
    all.push(v.map((c) => c / Math.hypot(...v)))
  return all
}

const angle = (a: readonly number[], b: readonly number[]) =>
  Math.acos(Math.min(1, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!))

test("the ground under a blade in one word: its normal within 0.06° whatever its slope, the layer's weight to the nearest 255th, the shader as its twin", () => {
  const uni = valuesAt(variety(), [0, 1.7, 0])
  const shader = shaderRun<{
    bladeGroundWord(normal: number[], weight: number): number
    bladeGroundOf(word: number): number[]
  }>(wgslModule(bladeGroundWordWgsl, bladeGroundOfWgsl), ['bladeGroundWord', 'bladeGroundOf'], {
    uni: { ...uni, localToClip: new Mat(uni.localToClip) },
  })
  let most = 0
  const all = normals(20000)
  for (let i = 0; i < all.length; i++) {
    const n = all[i]!,
      weight = Math.min(1, (i % 256) / 255 + ((i * 7) % 5) / 2000)
    const word = bladeGroundWord(n, weight),
      back = bladeGroundOf(word)
    const error = angle(n, back)
    most = Math.max(most, error)
    assert.ok(Math.abs(back[3]! - weight) <= 0.5 / 255 + 1e-9, `weight ${weight}: ${back[3]}`)
    // The shader in f32: its cells at most one off the twin's, its decoding the twin's.
    const ran = shader.bladeGroundWord(n, weight)
    for (const shift of [0, BLADE_NORMAL_BITS])
      assert.ok(Math.abs(((ran >>> shift) & 4095) - ((word >>> shift) & 4095)) <= 1)
    assert.equal(ran >>> 24, word >>> 24)
    const decoded = shader.bladeGroundOf(word)
    for (let k = 0; k < 4; k++) assert.ok(Math.abs(decoded[k]! - back[k]!) < 1e-6)
  }
  // The decoded normal’s error, the one change of the image: under 0.06° on any slope.
  assert.ok(most < (0.06 * Math.PI) / 180, `${(most * 180) / Math.PI}° at most`)
})
