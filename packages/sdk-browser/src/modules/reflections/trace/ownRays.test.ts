// The own rays of the outlines of what a sharp lobe shows (`ownRaysWgsl.ts`), the shipped WGSL run in JavaScript by `shaderRun`: the texel each
// pixel's own ray takes past the grid (`reflectionOwnSlot`), the rule that marks a block (`reflectionOneSurface`, `reflectionOwnWanted`), what
// their trace and answer write and the record they keep their triangle in, the layouts they run over, and the images that cast them
// (`ownRaysRun`); their rounds and their marking, `ownRayRounds.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_SURFACES_WGSL } from '../../../lighting/reflections/surfacesWgsl.ts'
import {
  hardwareHitLayout,
  hardwareSceneLayout,
  REFLECTION_TRACE_BINDINGS as B,
} from '../../../lighting/reflections/trace/traceBindings.ts'
import { device, reached } from '../../../lighting/reflections/trace/traceLayouts.fixture.ts'
import { reflectionTraceShader } from './trace.ts'
import { ownRaysRun } from './ownRaysWgsl.ts'

const HARDWARE = reflectionTraceShader(false, true)
type Pair = [number, number]
type Place = (g: number[]) => Pair

/** The texels the own rays of a viewport `viewport` in blocks of `block` take, each block's picked pixel at the place `place` gives it, held to
 *  the viewport (`reflectionPickedPixel`, the jitter `place`): every pixel's but the picked ones'. */
function ownTexels(block: Pair, viewport: Pair, place: Place) {
  const run = shaderRun<{
    reflectionOwnSlot: (p: number[]) => number[]
    reflectionPickedPixel: (g: number[]) => number[]
  }>(wgslModule(REFLECTION_SURFACES_WGSL), ['reflectionOwnSlot', 'reflectionPickedPixel'], {
    reflectionBlock: () => block,
    reflectionViewport: () => viewport,
    reflectionJitter: place,
  })
  const texels: Pair[] = []
  for (let y = 0; y < viewport[1]; y++)
    for (let x = 0; x < viewport[0]; x++) {
      const [px, py] = run.reflectionPickedPixel([
        Math.floor(x / block[0]),
        Math.floor(y / block[1]),
      ])
      if (px !== x || py !== y) texels.push(run.reflectionOwnSlot([x, y]) as Pair)
    }
  return texels
}

const SLOTS: [Pair, Pair, Place][] = [
  [[2, 2], [7, 5], (g) => [g[0]! % 2, g[1]! % 2]],
  [[2, 2], [8, 6], (g) => [(g[0]! + 1) % 2, (g[0]! + g[1]!) % 2]],
  [[2, 1], [7, 3], (g) => [g[1]! % 2, 0]],
  [[4, 4], [10, 9], (g) => [(g[0]! + g[1]!) % 4, (3 * g[0]! + g[1]!) % 4]],
]

// Mutant: the block's first pixel kept at its own place (no swap with the picked pixel's) — it lands on the grid's texel of its block.
test('every pixel but its block’s picked one owns a texel of its own inside the viewport, none of the grid’s, whatever the block and the jitter', () => {
  for (const [block, viewport, place] of SLOTS) {
    const texels = ownTexels(block, viewport, place)
    const grid = [Math.ceil(viewport[0] / block[0]), Math.ceil(viewport[1] / block[1])]
    const what = `${block} over ${viewport}`
    assert.equal(new Set(texels.map(String)).size, texels.length, `${what}: one texel each`)
    for (const [x, y] of texels) {
      assert.ok(x >= 0 && y >= 0 && x < viewport[0] && y < viewport[1], `${what}: ${x},${y}`)
      assert.ok(x >= grid[0] || y >= grid[1], `${what}: ${x},${y} past the grid`)
    }
  }
})

/** A hit of a block's ray: met at `at` on a triangle of normal `N` where `found`, `t` metres on from a pixel 10 m deep. */
const hit = (at: number[], N: number[], found = true, t = 10) => ({
  depth: 10,
  t,
  at,
  N,
  found,
  valid: true,
})
const one = shaderRun<{ reflectionOneSurface: (a: object, b: object) => boolean }>(
  HARDWARE,
  ['reflectionOneSurface'],
  {},
).reflectionOneSurface

const WALL = [1, 0, 0]
const FACE = [0, 0, -1]
const NONE = [0, 0, 0]
const sphere = (angle: number) => [Math.sin(angle), 0, Math.cos(angle)]
/** Pairs of neighbouring hits and whether they show one surface: a crease of 90°, the first a millimetre from its edge on one face, the
 *  second a centimetre from it on the other. */
const PAIRS: [string, object, object, boolean][] = [
  ['a wall met at a grazing angle', hit([0, 0, 10], WALL), hit([0, 0.1, 13], WALL), true],
  ['a block before a wall', hit([0, 0, 5], FACE), hit([0.02, 0, 9], FACE), false],
  ['a crease', hit([-0.001, 0, 5], FACE), hit([0, 0, 5.01], WALL), false],
  ['a sphere', hit(sphere(0), sphere(0)), hit(sphere(0.01), sphere(0.01)), true],
  ['a hit and a miss', hit([0, 0, 5], FACE), hit(NONE, NONE, false), false],
  ['two misses', hit(NONE, NONE, false), hit([1, 0, 0], NONE, false), true],
]

// Mutant: each pair judged by the first hit's plane alone — the crease read from its far side agrees.
test('two neighbouring hits show one surface on one plane however far apart, or on a gently curved surface; two across an occlusion or a crease, or a hit and a miss, do not — from either side', () => {
  for (const [what, a, b, same] of PAIRS)
    assert.deepEqual([one(a, b), one(b, a)], [same, same], what)
})

/** Whether the block at grid texel (5, 5) — its ray met `mine`, its lobe of roughness `rough` — casts its pixels' own rays, the blocks round it
 *  answering as `around` says (by `x,y`; a ray not sent whole elsewhere), on a perspective whose pixel is a millimetre at a unit depth. */
function wanted(rough: number, around: Record<string, object>, mine = hit([0, 0, 10], FACE)) {
  return shaderRun<{ reflectionOwnWanted: (g: number[]) => boolean }>(
    HARDWARE,
    ['reflectionOwnWanted'],
    {
      reflectionOwnHitAt: (g: number[]) =>
        g[0] === 5 && g[1] === 5 ? mine : (around[`${g[0]},${g[1]}`] ?? { valid: false }),
      reflectionPickedPixel: () => [10, 10],
      surfaceFlagsAt: () => 0,
      surfaceTopAt: () => [0, 0, 1, rough],
      reflectionBlock: () => [2, 2],
      reflectionView: { slab: [0.001, 0, 0, 1] },
    },
  ).reflectionOwnWanted([5, 5])
}

// Mutants: the lobe's footprint not read (the rough lobe marks); the centre's footprint alone (the contact's near hit leaves it unmarked).
test('a block marks its pixels where a neighbour whose ray went whole shows another surface and the lobe spreads under the block at the nearer hit', () => {
  const plane = hit([0.1, 0, 10], FACE)
  const behind = hit([0.1, 0, 14], FACE, true, 14)
  assert.equal(wanted(0, { '6,5': plane, '4,4': plane }), false, 'one plane round it')
  assert.equal(wanted(0, { '6,5': plane, '4,6': behind }), true, 'a mirror’s outline')
  assert.equal(wanted(0, { '4,6': { ...behind, valid: false } }), false, 'a ray the screen took')
  // A lobe of 0.1: 3 · 0.01 · 10 / (0.001 · 20) = 15 pixels at the centre's hit, 17.5 at the wall's — wider than the block.
  assert.equal(wanted(0.1, { '4,6': behind }), false, 'the lobe blurs the step away')
  // The same lobe meets the other surface 10 cm on, a third of a pixel wide there: the outline is as sharp as that.
  const near = hit([0.1, 0, 0.1], WALL, true, 0.1)
  assert.equal(wanted(0.1, { '6,6': near }), true, 'a contact’s outline')
})

/** What the trace of the own ray of the pixel (3, 4) of block (1, 2) writes and traces, its lobe sharp where `sharp`; its own texel (9, 1). */
function traced(sharp: boolean) {
  const stores: unknown[][] = []
  const walks: unknown[][] = []
  shaderRun<{ traceOwnHitAt: (own: object) => void }>(HARDWARE, ['traceOwnHitAt'], {
    surfaceRays: undefined,
    textureStore: (_: unknown, at: number[], layer: number, value: number[]) =>
      stores.push([at, layer, value[0]! >>> 0]),
    reflectionOwnSlot: () => [9, 1],
    surfaceFlagsAt: () => 0,
    surfaceReflects: () => true,
    reflectionPixelTraces: () => true,
    reflectingPixelAt: () => ({ P: [0, 0, 0], top: 0, topN: [0, 0, 1], flags: 0 }),
    reflectionTrianglesWhole: () => sharp,
    reflectionStoreRay: (texel: number[]) => (stores.push(['ray', texel]), [0, 0, 1]),
    reflectionOwnSample: () => [0.5, 0.5],
    isFirstPerson: () => false,
    reflectionSceneHitStore: (...args: unknown[]) => walks.push(args),
  }).traceOwnHitAt({ g: [1, 2], p: [3, 4], go: true })
  return { stores, walks }
}

// Mutants: the own ray kept at its block's texel; a pixel whose lobe is not sharp traced all the same; its triangle kept in its pixel's record.
test('a pixel keeps its own ray in its own texel and walks it from its start, the triangle kept in its block’s record; a lobe not sharp keeps none', () => {
  const cast = traced(true)
  assert.deepEqual(cast.stores, [['ray', [9, 1]]])
  assert.deepEqual(cast.walks[0]!.slice(2, 5), [[0, 0, 1], 0, [1, 2]], 'its block’s record')
  assert.deepEqual(traced(false), { stores: [[[9, 1], 0, 0xbf800000]], walks: [] }, 'none')
})

/** What the answer of the own ray of the pixel (3, 4) of block (1, 2), blocks of 2 × 2, writes, its texel's depth word `word`; and what it asked
 *  the stage: where the ray starts, the texel its draws are seeded by and the record the stage reads the triangle in (`reflectionRecordOf`). */
function answered(word: number) {
  const stores: unknown[][] = []
  const asked: unknown[][] = []
  const run = shaderRun<{
    traceOwnAnswerAt: (own: object) => void
    reflectionRecordOf: (coord: number[]) => number
  }>(HARDWARE, ['traceOwnAnswerAt', 'reflectionRecordOf'], {
    surfaceRays: undefined,
    traceOut: undefined,
    reflectionOwnSlot: () => [9, 1],
    textureLoad: () => [word, 0, 0, 0],
    textureStore: (_: unknown, at: number[], value: unknown) => stores.push([at, value]),
    reflectingPointAt: () => ({ P: [0, 0, 0], topN: [0, 0, 1] }),
    reflectionStoredRay: () => ({ ray: { R: [0, 0, 1] }, cone: 0.001, firstPerson: false }),
    reflectionBlock: () => [2, 2],
    // A record's first word as a number that tells its grid texel: (1, 2) is 201, the pixel (3, 4) would be 403.
    reflectionHitAt: (g: number[]) => g[0]! + 100 * g[1]!,
    reflectionSceneStage: (...args: unknown[]) => (
      asked.push([args[3], args[4], run.reflectionRecordOf(args[4] as number[])]),
      { radiance: [1, 2, 3], hit: true, distance: 4 }
    ),
    reflectionAnswerMoves: () => false,
    reflectionMoverHolds: () => false,
    makeFinite3: (c: number[]) => c,
    reflectionShownBy: (c: number[]) => c,
    freshPack: (r: number[], d: number, moves: boolean) => ['fresh', r, d, moves],
  })
  run.traceOwnAnswerAt({ g: [1, 2], p: [3, 4], go: true })
  return { stores, asked }
}

// Mutants: a texel whose pixel cast no ray left as an earlier image wrote it — the resolve would read that image's ray; the answer not told it is
// an own ray's (the record of its pixel read); its draws seeded by its block, which the block's other pixels share.
test('the own ray’s answer is written in its own texel as a ray sent whole is answered, its draws its pixel’s, its triangle its block’s record’s; a pixel that cast none writes no valid texel', () => {
  const lit = answered(0x3e800000)
  assert.deepEqual(lit.stores, [
    [
      [9, 1],
      ['fresh', [1, 2, 3], 4, false],
    ],
  ])
  assert.deepEqual(lit.asked[0], [0, [3, 4], 201], 'its start, its pixel, its block’s record')
  assert.deepEqual(answered(0xbf800000), {
    stores: [
      [
        [9, 1],
        [0, 0, 0, 0],
      ],
    ],
    asked: [],
  })
})

/** The kernels of the own rays and the layout each runs over. */
const OWN_LAYOUTS = [
  [hardwareHitLayout(device), 'markOwnRays'],
  [hardwareHitLayout(device), 'traceOwnHit'],
  [hardwareSceneLayout(device), 'traceOwnAnswer'],
] as const

// Mutant: the marking's list left out of the trace's layout (the marking runs over that group).
test('the marking and the own rays’ trace run over the trace’s layout, reading the rays as its storage; their answer over the answer’s', () => {
  for (const [layout, entry] of OWN_LAYOUTS) {
    const { entries } = layout as unknown as { entries: { binding: number }[] }
    const held = new Set(entries.map(({ binding }) => binding))
    for (const [binding, name] of reached(HARDWARE, entry))
      assert.ok(held.has(binding), `${entry} reaches ${name} (${binding}), its layout holds none`)
  }
  assert.ok(reached(HARDWARE, 'markOwnRays').has(B.pendingOut), 'it lists the blocks')
  assert.ok(!reached(HARDWARE, 'markOwnRays').has(B.raysRead), 'no sampled rays in that stage')
})

// Mutants: the front layer's blocks not compared — a water's finer grid would lay its texels over the own rays'; the hit lighting not read — it
// lights the rays sent whole again (every hit where forced, through the panes with refractions), an own ray the cards' light or stopped on glass.
test('an image casts own rays where the opaque blocks are larger than a pixel, the grid holds them exactly and the hit lighting is not asked', () => {
  assert.equal(ownRaysRun([2, 2], [2, 2], false), true)
  assert.equal(ownRaysRun([2, 1], [2, 1], false), true, 'the checkerboard')
  assert.equal(ownRaysRun([2, 2], [4, 4], false), true, 'a coarser front layer')
  assert.equal(ownRaysRun([1, 1], [1, 1], false), false, 'a ray a pixel already')
  assert.equal(ownRaysRun([2, 2], [1, 1], false), false, 'a finer front layer’s grid')
  assert.equal(ownRaysRun([2, 2], [2, 2], true), false, 'the hit lighting asked: the blend')
})

/** Whether the block of a grid texel whose depth word is `depth` and whose distance word is `distance` holds its pixels' own rays. */
const holdsOwnRays = (depth: number, distance: number) =>
  shaderRun<{ reflectionBlockOwnRays: (g: number[]) => boolean }>(
    wgslModule(REFLECTION_SURFACES_WGSL),
    ['reflectionBlockOwnRays'],
    {
      surfaceRaysRead: undefined,
      textureLoad: (_: unknown, _g: number[], layer: number) => [
        layer === 3 ? distance : depth,
        0,
        0,
        0,
      ],
    },
  ).reflectionBlockOwnRays([1, 2])

// Mutant: the mark read without this image's whole bit — a texel that casts no ray this image, or one the screen marches, keeps in its
// distance layer the word an earlier image left there, and its pixels would read rays of that image.
test('a block holds its pixels’ own rays where its ray went whole this image and its distance word says so: a mark an earlier image left is not read', () => {
  const DEPTH = 0x3e800000
  const OWN = 0xfffffffd
  assert.equal(holdsOwnRays(DEPTH | 1, OWN), true)
  assert.equal(holdsOwnRays(DEPTH | 1, 0), false, 'whole, its other pixels blended')
  assert.equal(holdsOwnRays(DEPTH, OWN), false, 'the screen marches it: an earlier image’s mark')
  assert.equal(holdsOwnRays(0xbf800000, OWN), false, 'no ray this image')
})
