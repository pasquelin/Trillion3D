// Whether a resolved pixel weighed a ray that went through a place a mover left this image (#1598), run in JavaScript by `shaderRun`: a
// ray that enters, past its start, a box a held cluster stood in at the last image and leaves it before what answered it
// (`reflectionThroughLeft`, `moversWgsl.ts`) — not one that ends in that box, starts in it or misses it, nor a cluster the list does not
// hold, nor any where the list is not this image's —; the resolve tells the pixel so wherever a ray it weighs, its centre's or a
// neighbour's, went through (`resolvePixel`), in the red half's sign bit, which no light sets and the light is read without
// (`resolvedLeft`, `texelRadiance`). The accumulation's side: `temporalLeft.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_MOVERS_WGSL } from './moversWgsl.ts'
import { REFLECTION_RESOLVE_WGSL } from './resolveWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'
import { reconstruction, RESOLVE_SCOPE } from './resolveRun.fixture.ts'

type Words = number[]
const texels = shaderRun<{
  freshPack: (r: number[], hit: number, moves: boolean) => Words
  freshMoves: (t: Words) => boolean
  freshHit: (t: Words) => number
  texelRadiance: (t: Words) => number[]
  resolvedLeft: (t: Words) => boolean
}>(
  wgslModule(REFLECTION_TEXEL_WGSL),
  ['freshPack', 'freshMoves', 'freshHit', 'texelRadiance', 'resolvedLeft'],
  {},
)

/** The view's word where the movers' list holds this image's movers (`reflectionMoversListed`). */
const LISTED = 16
const LIGHT = [0.5, 0.25, 0.125]

/** Whether the ray from `Q` along `d`, answered `hit` metres on, went through a place a mover left: the second cluster alone held, its
 *  box of the last image from (-0.25, -0.25, 4.75) to (0.25, 0.25, 5.25); the first's, not held, a metre aside; on an image of the view's
 *  word `word`. With it, the clusters whose boxes were read. */
function through(Q: number[], d: number[], hit: number, word = LISTED) {
  const read = new Set<number>()
  const corner = (c: number, low: boolean) => {
    read.add(c)
    const x = c === 1 ? 0 : 1
    return low ? [x - 0.25, -0.25, 4.75] : [x + 0.25, 0.25, 5.25]
  }
  const went = shaderRun<{
    reflectionThroughLeft: (Q: number[], d: number[], hit: number) => boolean
  }>(wgslModule(REFLECTION_MOVERS_WGSL), ['reflectionThroughLeft'], {
    reflectionView: { temporal: [0, 0, 0, word] },
    moverList: { held: [2, 0, 0, 0] },
    moverLowBefore: (c: number) => corner(c, true),
    moverHighBefore: (c: number) => corner(c, false),
  }).reflectionThroughLeft(Q, d, hit)
  return { went, read: [...read] }
}

test('a ray that enters the box a mover stood in at the last image and leaves it before what answered it went through the place it left; one that ends in it, falls short, starts in it or passes beside does not', () => {
  // The wall 20 m on, behind the place the block left: what the ray meets there the block hid.
  assert.deepEqual(through([0, 0, 0], [0, 0, 1], 20), { went: true, read: [1] })
  assert.equal(through([0, 0, 0], [0, 0, 1], 5).went, false, 'ends in the box: on the mover')
  assert.equal(through([0, 0, 0], [0, 0, 1], 4).went, false, 'short of the box')
  assert.equal(
    through([0, 0, 5], [0, 0, 1], 20).went,
    false,
    'from inside it: a mover’s own surface',
  )
  // Through the first cluster's box, which the list does not hold: its box never read.
  assert.deepEqual(through([1, 0, 0], [0, 0, 1], 20), { went: false, read: [1] })
  assert.deepEqual(
    through([0, 0, 0], [0, 0, 1], 20, 0),
    { went: false, read: [] },
    'no list this image',
  )
})

test('a resolved texel tells whether a ray it weighed went through a place a mover left in its red half’s sign, its light, its hit and its mark read whole beside it', () => {
  const t = texels.freshPack(LIGHT, 20, true).slice(0, 2)
  const told = [t[0]! | 0x8000, t[1]!]
  assert.deepEqual(
    [
      texels.resolvedLeft(told),
      texels.texelRadiance(told),
      texels.freshHit(told),
      texels.freshMoves(told),
    ],
    [true, LIGHT, 20, true],
  )
  assert.equal(texels.resolvedLeft(t), false, 'no light sets it')
})

/** What the resolve writes for the pixel `coord` — whether it is told a ray it weighs went through a place a mover left, its light —, every
 *  grid texel's ray answered by a still surface 20 m on, those of `through` having gone through a place a mover left on their way
 *  (`reflectionThroughLeft`, held above), on an image whose movers' list is this image's where `listed`; the texels whose rays were read
 *  for it. `scope` the lobe and the blocks. */
function resolvedOver(coord: number[], went: number[][], scope: object, listed = true) {
  const reads: number[][] = []
  const run = shaderRun<{ resolvePixel: (coord: number[], layer: number) => Words }>(
    wgslModule(REFLECTION_RESOLVE_WGSL),
    ['resolvePixel'],
    {
      ...RESOLVE_SCOPE,
      textureLoad: () => texels.freshPack(LIGHT, 20, false),
      reflectionMoversListed: () => listed,
      reflectionRayData: (g: number[]) => (
        reads.push([g[0]!, g[1]!]),
        { Q: [g[0], g[1], 0], d: [0, 0, 1], pdf: 1 }
      ),
      reflectionThroughLeft: (Q: number[]) =>
        listed && went.some(([x, y]) => Q[0] === x && Q[1] === y),
      ...scope,
    },
  )
  const t = run.resolvePixel(coord, 0).slice(0, 2)
  return { left: texels.resolvedLeft(t), light: texels.texelRadiance(t), reads }
}

/** The pixel `coord` of a checkerboard (blocks two pixels across, one down, each block's jitter pixel its left one), a true mirror's,
 *  which reconstructs nothing; `over`, what an image says otherwise. */
const checker = (coord: number[], went: number[][], listed = true, over: object = {}) =>
  resolvedOver(
    coord,
    went,
    {
      surfaceTopAt: () => [0, 0, 1, 0],
      lobeAlpha: () => 0,
      reflectionBlock: () => [2, 1],
      reflectionPickedPixel: (g: number[]) => [g[0]! * 2, g[1]!],
      reflectionDone: () => false,
      ...over,
    },
    listed,
  )

test('a pixel is told so where its own ray went through a place a mover left, or a neighbour’s ray it borrows; the jitter pixel by its own alone; its light as it was', () => {
  // The jitter pixel (4, 3) weighs its block's texel (2, 3) alone.
  assert.deepEqual(checker([4, 3], [[2, 3]]), {
    left: true,
    light: LIGHT,
    reads: [[2, 3]],
  })
  assert.equal(checker([4, 3], []).left, false)
  assert.equal(checker([4, 3], [[3, 3]]).left, false, 'a neighbour’s ray it does not weigh')
  // Pixel (5, 3) borrows a quarter of (2, 3), (3, 3), (2, 2) and (2, 4).
  assert.equal(checker([5, 3], [[3, 3]]).left, true, 'a neighbour’s ray it borrows')
  assert.equal(checker([5, 3], [[2, 4]]).left, true)
})

// Behaviour: seven pixels across, the last block holds the pixel 6 alone; its jitter pixel (7) falls past the image, so its ray is cast from
// the pixel 6 (`reflectionPickedPixel`), which then weighs it alone as any pixel a ray is cast from. Mutant: told by the jitter itself, the
// pixel 6 is taken for a borrower and blurs its own ray with its neighbours' — the accumulation holding it for the ray's own pixel.
test('the last pixel of an odd-width checkerboard, its block’s ray cast from it where the jitter pixel falls past the image, weighs that ray alone', () => {
  const edge = checker([6, 3], [], true, {
    reflectionJitter: () => [1, 0],
    reflectionPickedPixel: (g: number[]) => [Math.min(g[0]! * 2 + 1, 6), g[1]!],
  })
  assert.deepEqual(edge.reads, [[3, 3]])
})

test('where the list is not this image’s, no pixel is told so and no ray is read for it', () => {
  assert.deepEqual(checker([5, 3], [[3, 3]], false), { left: false, light: LIGHT, reads: [] })
})

/** The pixel (5, 5) of a rough lobe's reconstruction (`reconstruction`): its neighbours weighed but where `weights` says otherwise. */
const reconstructed = (went: number[][], weights: Record<string, number> = {}) =>
  resolvedOver([5, 5], went, reconstruction(weights))

test('a rough pixel is told so where a reconstruction’s neighbour it weighs went through a place a mover left; not by one that weighs nothing', () => {
  assert.equal(reconstructed([[7, 5]]).left, true, 'a neighbour’s ray')
  assert.equal(reconstructed([]).left, false)
  assert.equal(reconstructed([[7, 5]], { '7,5': 0 }).left, false, 'a neighbour weighing nothing')
})
