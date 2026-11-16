// Whether a fresh texel's light is that of a surface that moves by itself, run in JavaScript by `shaderRun`: the screen's answer to a
// ray tells it where the surface it met moves (`reflectionSeenAnswer`, `reflectionAnswerMoves`), the texel carries it in the blue
// half's sign bit, which no light sets (`freshPack`, `freshMoves`, `texelRadiance`), and the resolve tells a pixel so wherever a texel
// it weighs is a mover's — the light it borrows from its neighbours' rays included, though the hit it hands on is one texel's alone; a
// point a ray met in the box a placement that moved stands in is a mover's (`reflectionMoverHolds`), what no lit image tells.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { reflectionSeenWgsl } from './seen.ts'
import { REFLECTION_MOVERS_WGSL } from './moversWgsl.ts'
import { REFLECTION_RESOLVE_WGSL } from './resolveWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'

type Words = number[]
interface Texels {
  freshPack: (r: number[], hit: number, moves: boolean) => Words
  freshMoves: (t: Words) => boolean
  freshHit: (t: Words) => number
  freshValid: (t: Words) => boolean
  texelRadiance: (t: Words) => number[]
  texelWords: (r: number[], high: number) => Words
}
const texels = shaderRun<Texels>(
  wgslModule(REFLECTION_TEXEL_WGSL),
  ['freshPack', 'freshMoves', 'freshHit', 'freshValid', 'texelRadiance', 'texelWords'],
  {},
)

test('a fresh texel carries whether its light is a mover’s beside its light, its hit and its valid bit, each read whole', () => {
  for (const moves of [false, true]) {
    const t = texels.freshPack([0.25, 1.5, 3], 12.5, moves).slice(0, 2)
    assert.deepEqual(
      [texels.freshMoves(t), texels.texelRadiance(t), texels.freshHit(t), texels.freshValid(t)],
      [moves, [0.25, 1.5, 3], 12.5, true],
      `moves ${moves}`,
    )
  }
  // No light sets the bit: a blue of zero signed negative, or below zero, is held at zero, its sign clear.
  for (const blue of [-0, -2])
    assert.equal(
      texels.freshMoves(texels.texelWords([1, 1, blue], 0).slice(0, 2)),
      false,
      `${blue}`,
    )
  assert.deepEqual(texels.texelRadiance(texels.texelWords([1, 1, -2], 0).slice(0, 2)), [1, 1, 0])
})

/** The screen's answer to a ray that met, at the screen point (10.5, 20.5), a surface the last image showed where `shown`, moving by
 *  itself where `moving`; whether the ray's answer is told a mover's, and the points asked. */
function screenAnswer(moving: boolean, shown = true) {
  const asked: number[][] = []
  const run = shaderRun<{
    reflectionSeenAnswer: (...args: unknown[]) => { hit: boolean }
    reflectionAnswerMoves: (hit: boolean) => boolean
  }>(wgslModule(reflectionSeenWgsl(1)), ['reflectionSeenAnswer', 'reflectionAnswerMoves'], {
    reflectionView: { historyThickness: 0.1 },
    worldAt: () => [0, 0, 1],
    reflectionPast: () => ({ pixel: [10.5, 20.5], z: 0.5, valid: true }),
    reflectionEdgeNoise: () => 0.5,
    reflectionHitVignette: () => 1,
    reflectionPastTexel: () => [10, 20],
    reflectionPastShown: () => ({ texel: [10, 20], shown }),
    reflectionLitAt: () => [2, 2, 2],
    reflectionClampRay: (c: number[]) => c,
    reflectionMovesAt: (S: number[]) => (asked.push([S[0]!, S[1]!]), moving),
  })
  const answer = run.reflectionSeenAnswer(
    [0, 0, 0],
    [10.5, 20.5],
    0.5,
    [10.5, 20.5],
    [1, 0, 0],
    [3, 4],
    true,
  )
  return { hit: answer.hit, mover: run.reflectionAnswerMoves(answer.hit), asked }
}

test('the screen’s answer to a ray that met a surface moving by itself is a mover’s; a still surface’s, or a hit the last image did not show, is not', () => {
  assert.deepEqual(screenAnswer(true), { hit: true, mover: true, asked: [[10.5, 20.5]] })
  assert.deepEqual(screenAnswer(false), { hit: true, mover: false, asked: [[10.5, 20.5]] })
  assert.deepEqual(screenAnswer(true, false), { hit: false, mover: false, asked: [] })
})

/** What the resolve writes for the pixel `coord` — whether its light is a mover's, its hit, its light —, the grid texels' rays met
 *  still surfaces 20 m on but those of `moving`, a mover 5 m on; `scope` the lobe, the blocks and the rest the test asks for. */
function resolvedOver(coord: number[], moving: number[][], scope: object) {
  const run = shaderRun<{ resolvePixel: (coord: number[], layer: number) => Words }>(
    wgslModule(REFLECTION_RESOLVE_WGSL),
    ['resolvePixel'],
    {
      surfaceFlagsAt: () => 0,
      surfaceReflects: () => true,
      reflectionPixelTraces: () => true,
      reflectionGridSize: () => [16, 16],
      reflectionJitter: () => [0, 0],
      reflectionRayTraces: () => true,
      reflectionRayDepth: () => 1,
      reflectionDenoised: (c: number[]) => c,
      reflectionLinear: (c: number[]) => c,
      // No movers' list this image: no ray is asked whether it went through a place a mover left (`resolveLeft.test.ts`).
      reflectionMoversListed: () => false,
      freshIn: {},
      textureLoad: (_: object, g: number[]) => {
        const mover = moving.some(([x, y]) => x === g[0] && y === g[1])
        return texels.freshPack(mover ? [0, 0, 1] : [0.5, 0.5, 0.5], mover ? 5 : 20, mover)
      },
      ...scope,
    },
  )
  const t = run.resolvePixel(coord, 0).slice(0, 2)
  return { moves: texels.freshMoves(t), hit: texels.freshHit(t), light: texels.texelRadiance(t) }
}

/** What the resolve writes for the pixel `coord` of a checkerboard (blocks two pixels across, one down, each block's jitter pixel its
 *  left one), a true mirror's, which reconstructs nothing. */
const resolved = (coord: number[], moving: number[][]) =>
  resolvedOver(coord, moving, {
    surfaceTopAt: () => [0, 0, 1, 0],
    lobeAlpha: () => 0,
    reflectionBlock: () => [2, 1],
    reflectionPickedPixel: (g: number[]) => [g[0]! * 2, g[1]!],
    reflectionDone: () => false,
  })

test('a pixel that borrows a mover’s light from a neighbour’s ray is told its light is a mover’s, its hit its own block’s still one', () => {
  // Pixel (5, 3) borrows: its block's texel (2, 3), the one beside it (3, 3), above (2, 2) and below (2, 4), a quarter each.
  const borrowed = resolved([5, 3], [[3, 3]])
  assert.deepEqual(borrowed, { moves: true, hit: 20, light: [0.375, 0.375, 0.625] })
  assert.equal(resolved([5, 3], []).moves, false, 'no texel it weighs a mover’s')
  // The jitter pixel (4, 3) weighs its own texel alone: a neighbour's mover is none of its light.
  assert.equal(resolved([4, 3], [[3, 3]]).moves, false)
  assert.equal(resolved([4, 3], [[2, 3]]).moves, true)
})

/** What the resolve writes for the pixel (5, 5) of a lobe of roughness 0.3 traced a ray a pixel, its own ray's still: its reconstruction
 *  reads two neighbours, (7, 5) and (5, 7), each weighing one on its lobe but where `weights` says otherwise. */
const reconstructed = (moving: number[][], weights: Record<string, number> = {}) =>
  resolvedOver([5, 5], moving, {
    surfaceTopAt: () => [0, 0, 1, 0.3],
    lobeAlpha: () => 0.09,
    reflectionBlock: () => [1, 1],
    reflectionPickedPixel: (g: number[]) => g,
    reflectionDone: () => true,
    reflectionView: {
      spread: [4, 0, 0.5, 0],
      reconstructionScale: 1,
      viewProj: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
      taps: [2, 0, 0, 0],
    },
    reflectingPixelAt: () => ({ P: [0, 0, 0], V: [0, 0, 1], top: 0.3, topN: [0, 0, 1] }),
    reflectionTopLobe: () => ({ lobe: [0, 0, 0, 0.09], across: 0.09 }),
    reflectionFrameOf: () => ({ T: [1, 0, 0], B: [0, 1, 0] }),
    resolveCentreWeight: () => 1,
    reflectionReuseSeed: () => [0, 0],
    reflectionReuseTap: (k: number) => (k === 0 ? [0.5, 0] : [0, 0.5]),
    reflectionRayData: (g: number[]) => ({ Q: [g[0], g[1], 0], d: [0, 0, 1], pdf: 1 }),
    reflectionReuseWeight: (...args: number[][]) => weights[`${args[5]![0]},${args[5]![1]}`] ?? 1,
  })

test('a rough pixel whose light a reconstruction’s neighbour lends from a mover is told its light is a mover’s; a neighbour that weighs nothing lends none', () => {
  // Its own ray met the still surface; the neighbour (7, 5) met the mover 5 m on: a third of its light and its hit are the mover's.
  assert.deepEqual(
    [reconstructed([[7, 5]]).moves, reconstructed([[7, 5]]).hit],
    [true, 5],
    'a neighbour’s mover',
  )
  assert.equal(reconstructed([]).moves, false, 'no neighbour met a mover')
  assert.equal(
    reconstructed([[7, 5]], { '7,5': 0 }).moves,
    false,
    'the mover’s neighbour weighs nothing',
  )
})

test('a point a ray met in the box a placement that moved stands in now is a mover’s, on an image the movers’ list holds; none past it, nor where no list was made, which reads none of it', () => {
  const reads: number[] = []
  const holds = (word: number, H: number[], reach = 0) =>
    shaderRun<{ reflectionMoverHolds: (H: number[], reach: number) => boolean }>(
      wgslModule(REFLECTION_MOVERS_WGSL),
      ['reflectionMoverHolds'],
      {
        reflectionView: { temporal: [0, 0, 0, word] },
        // The second cluster alone held, its box from (-1, 0, 4) to (1, 2, 6).
        moverList: { held: [2, 0, 0, 0] },
        moverLow: (c: number) => (reads.push(c), [-1, 0, 4]),
        moverHigh: (c: number) => (reads.push(c), [1, 2, 6]),
      },
    ).reflectionMoverHolds(H, reach)
  assert.equal(holds(16, [0, 1, 5]), true, 'in the box')
  assert.deepEqual([...new Set(reads)], [1], 'the cluster held alone')
  assert.equal(holds(16, [0, 1, 7]), false, 'past it')
  // A hit of a mesh's field stands off the mesh by up to its reach (`msdfTraceDerived`): the box grows by it, no farther.
  assert.equal(holds(16, [0, -0.05, 5], 0.1), true, 'under the box, within the hit’s reach')
  assert.equal(holds(16, [0, -0.2, 5], 0.1), false, 'past the hit’s reach')
  reads.length = 0
  assert.equal(holds(0, [0, 1, 5]), false, 'no list this image')
  assert.deepEqual(reads, [], 'none of it read')
})
