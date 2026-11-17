// A pixel that cast its own ray this image (`resolveOwnRay`, `resolvePixel`, run in JavaScript by `shaderRun`): a pixel of a block whose
// pixels cast their own rays (`reflectionBlockOwnRays`) takes the ray it cast alone, read in its own texel (`reflectionOwnSlot`) — the
// picked pixel's the block's —, told so in the green half's sign of the resolved texel (`resolvedOwn`), which no light sets and the light is
// read without; every other pixel blends the grid's rays as before, and on an image that casts no own ray no block's mark is read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_RESOLVE_WGSL } from './resolveWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'
import { REFLECTION_COUNTS } from './constants.ts'
import { RESOLVE_SCOPE } from './resolveRun.fixture.ts'

type Words = number[]
const texels = shaderRun<{
  freshPack: (r: number[], hit: number, moves: boolean) => Words
  freshHit: (t: Words) => number
  texelRadiance: (t: Words) => number[]
  texelWords: (r: number[], high: number) => Words
  resolvedOwn: (t: Words) => boolean
}>(
  wgslModule(REFLECTION_TEXEL_WGSL),
  ['freshPack', 'freshHit', 'texelRadiance', 'texelWords', 'resolvedOwn'],
  {},
)

/** The texel of the grid's textures the own rays below are read in. */
const SLOT = [40, 40]
const GREY = [0.5, 0.5, 0.5]

/** The block marks the resolve read (`reflectionBlockOwnRays`). */
let marksRead = 0

/** What the resolve writes for the pixel `coord` of blocks of 2 × 2, each block's picked pixel its first, the grid's rays meeting grey light
 *  20 m on: whether its light is its own ray's, its light and its hit. Block (2, 2) casts its pixels' own rays where `marked`, the own ray of
 *  the pixel meeting the light `own` 3 m on (none where unsaid), on an image that casts own rays where `casts`. A true mirror, which
 *  reconstructs nothing. */
function resolved(coord: number[], marked: boolean, own?: number[], casts = true) {
  const t = shaderRun<{ resolvePixel: (coord: number[], layer: number) => Words }>(
    wgslModule(REFLECTION_RESOLVE_WGSL),
    ['resolvePixel'],
    {
      ...RESOLVE_SCOPE,
      reflectionMoversListed: () => false,
      surfaceTopAt: () => [0, 0, 1, 0],
      lobeAlpha: () => 0,
      reflectionBlock: () => [2, 2],
      reflectionPickedPixel: (g: number[]) => [g[0]! * 2, g[1]! * 2],
      reflectionDone: (bit: number) => casts && bit === REFLECTION_COUNTS.REFLECTION_OWN_RAYS,
      reflectionBlockOwnRays: (g: number[]) => (marksRead++, marked && g[0] === 2 && g[1] === 2),
      reflectionOwnSlot: () => SLOT,
      textureLoad: (_: object, g: number[]) =>
        g[0] === SLOT[0]
          ? own
            ? texels.freshPack(own, 3, false)
            : [0, 0, 0, 0]
          : texels.freshPack(GREY, 20, false),
    },
  )
    .resolvePixel(coord, 0)
    .slice(0, 2)
  return { own: texels.resolvedOwn(t), light: texels.texelRadiance(t), hit: texels.freshHit(t) }
}

// Mutants: the block's mark not read (the unmarked block's pixel takes a ray it did not cast this image); the picked pixel sent to an own texel
// it never wrote, or left to the blend (a neighbour's ray that met a mover made its light a mover's in part: the accumulation kept what the
// mover left at one pixel of an outline in four); the resolved texel not told (the accumulation would hold it as a reconstructed sample).
test('a pixel of a marked block takes the ray it cast alone, told so, its picked pixel the block’s; a pixel of a block not marked, or one that cast none, blends the grid’s rays', () => {
  const RED = [1, 0.25, 0]
  assert.deepEqual(resolved([5, 5], true, RED), { own: true, light: RED, hit: 3 })
  assert.deepEqual(
    resolved([4, 4], true, RED),
    { own: true, light: GREY, hit: 20 },
    'picked: the block’s ray, alone',
  )
  assert.deepEqual(
    resolved([4, 4], false, RED),
    { own: false, light: GREY, hit: 20 },
    'picked, its block not marked',
  )
  assert.deepEqual(resolved([5, 5], false, RED), { own: false, light: GREY, hit: 20 }, 'not marked')
  assert.deepEqual(resolved([5, 5], true), { own: false, light: GREY, hit: 20 }, 'cast none')
})

// Mutant: the view's word not read — every reflecting pixel reads its block's mark, on every image.
test('on an image that casts no own ray — the front surface’s, a ray a pixel, no triangles, their kernels compiling — a pixel reads no block’s mark and blends', () => {
  const RED = [1, 0.25, 0]
  marksRead = 0
  assert.deepEqual(resolved([5, 5], true, RED, false), { own: false, light: GREY, hit: 20 })
  assert.equal(marksRead, 0, 'no mark read')
  resolved([5, 5], true, RED)
  assert.equal(marksRead, 1, 'where it casts them, its block’s')
})

// Mutant: the light read with the bit (a green of minus itself). A light's words carry no sign of green, which the bit would be.
test('the own ray’s bit is read without the light, and no light sets it', () => {
  const t = texels.freshPack([0.25, 1.5, 3], 12.5, false).slice(0, 2)
  const told = [(t[0]! | 0x80000000) >>> 0, t[1]!]
  assert.deepEqual([texels.resolvedOwn(told), texels.texelRadiance(told)], [true, [0.25, 1.5, 3]])
  for (const green of [-0, -2])
    assert.equal(texels.resolvedOwn(texels.texelWords([1, green, 1], 0).slice(0, 2)), false)
})
