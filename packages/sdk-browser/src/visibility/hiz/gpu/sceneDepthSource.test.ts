// The pyramid built again over the scene's depth (`sceneDepthSource.ts`) is the build over level 0,
// bit for bit, where the depth holds level 0's words: the same kernel text, and its reads — the
// opaque depth, the trace layers' fold — answer the same words for every pixel, the depth read once
// and written into level 0 as it was read, the background past the drawn size. A raster that drew
// nothing into the depth after the image's build leaves the pyramid and level 0 as they were.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { HIZ_IMAGE_LEVEL0, HIZ_SHADER, hizBuildShader } from './shader.ts'
import { HIZ_SCENE_DEPTH_SOURCE } from './sceneDepthSource.ts'

const SCENE = hizBuildShader(HIZ_IMAGE_LEVEL0, HIZ_SCENE_DEPTH_SOURCE)

test('the build over the scene’s depth is the build over level 0’s kernel, its depth read in the scene’s depth', () => {
  const last = 'hizPutBound(dst.x+ty*dst.y+tx,bound);'
  const kernel = (code: string) =>
    code.slice(code.indexOf('fn hizLoadDepthTile'), code.lastIndexOf(last) + last.length)
  assert.ok(kernel(HIZ_SHADER).length > 1000)
  assert.equal(kernel(SCENE), kernel(HIZ_SHADER))
  assert.match(SCENE, /var sceneDepth:texture_depth_2d/)
  assert.doesNotMatch(SCENE, /textureLoad\(level0,/)
})

/** A depth of `w × h` words: reverse-Z, the background 0 and the near plane 1 among them, and
 *  depths a float of [0, 1] holds — what an export writes. */
function depths(w: number, h: number, rand: () => number) {
  const specials = [0, 1, 2 ** -24, 1 - 2 ** -24, 1e-7]
  return Float32Array.from({ length: w * h }, () =>
    rand() < 0.1 ? specials[Math.floor(rand() * specials.length)]! : rand() ** 3,
  )
}

type Reads = {
  hizOpaqueAt(q: number[]): number
  hizFrontOf(q: number[], opaque: number): number
  hizStoreOpaque(q: number[], z: number): void
  hizClearBeyond(x: number, y: number): void
}

test('where the scene’s depth holds level 0’s words, every read answers level 0’s, bit for bit, and level 0 is written with them', () => {
  const rand = lcgRandom(7)
  const w = 13,
    h = 9
  const opaque = depths(w, h, rand),
    front = depths(w, h, rand)
  const at = ([x, y]: number[]) => y! * w + x!
  for (const folds of [0, 1]) {
    const hizUni = { front: folds, b: w, c: h }
    // Level 0 read in place: the opaque layer 0, the front layer 1.
    const level0 = { layers: [opaque, front] }
    const before = shaderRun<Reads>(HIZ_SHADER, ['hizOpaqueAt', 'hizFrontOf'], {
      level0,
      hizUni,
      textureLoad: (t: typeof level0, q: number[], layer: number) => [
        t.layers[layer]![at(q)]!,
        0,
        0,
        0,
      ],
    })
    // The scene's depth holding the same words; level 0 written as the build reads.
    const written = new Float32Array(16 * 12).fill(-1)
    const sceneDepth = { depth: opaque },
      frontDepth = { depth: front },
      level0Out = {}
    const after = shaderRun<Reads>(
      SCENE,
      ['hizOpaqueAt', 'hizFrontOf', 'hizStoreOpaque', 'hizClearBeyond'],
      {
        sceneDepth,
        frontDepth,
        level0Out,
        hizUni,
        textureLoad: (t: unknown, q: number[]) =>
          t === sceneDepth ? opaque[at(q)]! : [front[at(q)]!, 0, 0, 0],
        textureStore: (_t: unknown, [x, y]: number[], v: number[]) => {
          written[y! * 16 + x!] = v[0]!
        },
        textureDimensions: () => [16, 12],
      },
    )
    const bits = (z: number) => new Uint32Array(Float32Array.of(z).buffer)[0]
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const q = [x, y]
        const z = after.hizOpaqueAt(q)
        assert.equal(bits(z), bits(before.hizOpaqueAt(q)), `opaque at ${q}`)
        assert.equal(
          bits(after.hizFrontOf(q, z)),
          bits(before.hizFrontOf(q, z)),
          `folded at ${q}, fold ${folds}`,
        )
        after.hizStoreOpaque(q, z)
        assert.equal(bits(written[y * 16 + x]!), bits(opaque[at(q)]!), `level 0 at ${q}`)
      }
    // Past the drawn size, level 0 is the background, as the export left it.
    for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) after.hizClearBeyond(x, y)
    for (let y = 0; y < 12; y++)
      for (let x = 0; x < 16; x++)
        if (x >= w || y >= h) assert.equal(written[y * 16 + x], 0, `background at ${x}, ${y}`)
  }
})
