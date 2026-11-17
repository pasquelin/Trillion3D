// The own rays of the outlines under the hit lighting (`ownRaysWgsl.ts`): each round's hits lit as the block's ray's are, by the hit lighting's
// own passes over the round's list (`litDirectOwn`, `litFinishOwn`, `litOwnTexel`, the shipped WGSL run in JavaScript by `shaderRun`), compiled
// with the own rays on the scene stage's program (`hardwareOwnRayKernels`), and encoded in each round between its answer and the next round's
// trace (`dispatchOwnRays`, `encodeOwnHitLighting`): the four pixels of a block under one light law.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { layoutProblems } from '../../../gpu/core/wgslLayoutMatch.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { NO_SCENE_MASKS } from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { litCompactProgram } from '../../../lighting/reflections/hitLighting/litWgsl.ts'
import { hardwareOwnRayKernels } from '../reflectionPipelines.ts'
import {
  BLOCK,
  DIRECT,
  ENTRY,
  FINISH,
  finished,
  litRounds,
  PIXEL,
  program,
  recordOf,
  SLOT,
  texel,
} from './ownRaysLit.fixture.ts'

installGpuGlobals()

/** The trace `litOwnTexel` names for block (1, 2): the round's pixel inside the viewport where `inside`, its texel's depth word `word`. */
const ownTexel = (inside: boolean, word: number) =>
  shaderRun<{ litOwnTexel: (g: number[]) => { coord: number[]; at: number[]; go: boolean } }>(
    DIRECT,
    ['litOwnTexel'],
    {
      reflectionOwnPixelAt: (g: number[]) => ({ g, p: PIXEL, go: inside }),
      reflectionOwnSlot: () => SLOT,
      surfaceRays: undefined,
      textureLoad: () => [word, 0, 0, 0],
    },
  ).litOwnTexel(BLOCK)

// Mutant: the depth of the round's own texel not read (`own.go` alone) — a pixel that cast no ray this round is lit from the hit its block's
// record kept of an earlier round, which listed the block.
test('a round lights the ray of the pixel it serves, in the texel that pixel owns, its noises over the screen drawn at that pixel; none where the pixel lies past the viewport or cast no ray this round', () => {
  assert.deepEqual(ownTexel(true, 0x3e800000), { coord: PIXEL, at: SLOT, draws: PIXEL, go: true })
  assert.equal(ownTexel(false, 0x3e800000).go, false, 'past the viewport')
  assert.equal(ownTexel(true, 0xbf800000).go, false, 'no ray this round')
})

// Mutants: the round's second pass over the grid's trace (`litGridTexel` in `litFinishOwn`) — the block's ray lit again, its pixel's answer
// left the cards'; the answer written at the block's texel (`vec2i(g)`) — the block's ray overwritten by its pixel's; a round's noises over
// the screen drawn at its texel (`LitTexel(own.p,at,at,`, `texel.at` in the edge's look or in what the lit image shows) — on the texels'
// lattice, another law than its answer without the hit lighting.
test('a round’s second pass writes the lit answer of its pixel’s ray in that pixel’s texel, its noises over the screen drawn at that pixel as its answer without the hit lighting draws them, the record and radiance its block’s; the grid’s pass its block’s texel, drawn there', () => {
  assert.deepEqual(finished('litFinishOwn'), [
    ['slot', BLOCK],
    ['ray', SLOT],
    ['record', BLOCK],
    ['slot', BLOCK],
    ['draws', PIXEL],
    ['seen', PIXEL],
    ['answer', SLOT],
  ])
  assert.deepEqual(
    finished('litFinish').filter(([what]) => what !== 'slot' && what !== 'record'),
    [
      ['ray', BLOCK],
      ['draws', BLOCK],
      ['seen', BLOCK],
      ['answer', BLOCK],
    ],
    'the grid’s texel',
  )
  assert.deepEqual(finished('litFinishOwn', texel(false)), [], 'no ray this round: nothing read')
})

/** What the first pass of a round (`litDirectOwn`) seeds its path's noise with and lights in, its trace `own`. */
function pathOf(own: { coord: number[]; at: number[]; go: boolean }) {
  const calls: unknown[][] = []
  shaderRun<{ litDirectOwn: (thread: number[], groups: number[]) => void }>(
    DIRECT,
    ['litDirectOwn'],
    {
      flatIndex: () => 0,
      litList: { count: 1 },
      litSorted: [ENTRY],
      reflectionHits: new Array(210).fill(0),
      directLights: { count: 0 },
      reflectionView: { temporal: [0, 0, 0, 0] },
      litOwnTexel: () => own,
      litTraceOf: () => ({ R: [0, 0, 1], ray: { origin: [0, 0, 0], far: 9, flags: 0 } }),
      reflectionHitAt: (g: number[]) => recordOf(g),
      ptRandCreateDiffused: (seed: number[]) => (calls.push(['draws', seed]), {}),
      litSlot: (g: number[]) => recordOf(g),
      litPath: (slot: number) => calls.push(['path', slot]),
    },
  ).litDirectOwn([0, 0, 0], [1, 1, 1])
  return calls
}

// Mutants: the path's noise seeded by the block (`ptRandCreateDiffused(g`) — a block's pixels would share a draw; a pixel with no ray this
// round lit all the same (`litDirectAt` without its `go` test).
test('a round’s first pass draws its path from the texel of the pixel it serves, into its block’s radiance; a pixel with no ray this round none', () => {
  assert.deepEqual(pathOf(texel(true)), [
    ['draws', SLOT],
    ['path', recordOf(BLOCK)],
  ])
  assert.deepEqual(pathOf(texel(false)), [])
})

// Mutant: the list emptied by no store (a round's compaction would append past the last round's entries).
test('the list of the hits to light is emptied inside a pass by a thread of its own', () => {
  assert.match(litCompactProgram(), /fn litReset\(\)\{atomicStore\(&litList\.count,0u\);\}/)
})

/** The entries a fake device compiled, and the entries of each group of a pipeline's layout (the fake device hands descriptors back). */
const entriesOf = (pipelines: GPUComputePipelineDescriptor[]) =>
  pipelines.map(({ compute }) => compute.entryPoint!)
const groupsOf = (descriptor: GPUComputePipelineDescriptor) =>
  [...(descriptor.layout as unknown as GPUPipelineLayoutDescriptor).bindGroupLayouts].map(
    (layout) =>
      (layout as unknown as GPUBindGroupLayoutDescriptor).entries as GPUBindGroupLayoutEntry[],
  )

// Mutants: the own rays compiled on the program without the hit lighting where the stage marks the hits (`'none'`) — their records of four
// words against the stage's five; the round's hit lighting not made (`lit` undefined) — its hits keep the cards' light; its list not emptied
// (no `reset`) — a round's compaction appends past the last round's entries.
test('where the scene stage marks the hits to light again, the own rays are compiled on its program with the hit lighting of a round; elsewhere without', () => {
  const plain = fakeDevice()
  assert.equal(hardwareOwnRayKernels(plain.device, WORD_LIGHT_FORMAT).lit, undefined)
  assert.deepEqual(entriesOf(plain.computePipelines), [
    'markOwnRays',
    'traceOwnHit',
    'traceOwnAnswer',
  ])
  const { device, computePipelines } = fakeDevice()
  const lit = hardwareOwnRayKernels(device, WORD_LIGHT_FORMAT, NO_SCENE_MASKS, true).lit
  assert.ok(lit && 'reset' in lit, 'the list emptied in the pass')
  const entries = entriesOf(computePipelines)
  for (const entry of ['litReset', 'litCompact', 'litDirectOwn', 'litFinishOwn'])
    assert.ok(entries.includes(entry), entry)
  const hit = computePipelines.find(({ compute }) => compute.entryPoint === 'traceOwnHit')!
  assert.match((hit.compute.module as unknown as { code: string }).code, /litMaterialKey/)
})

// Mutant: the round's group left out of the layouts of a round's lit passes (`[...groups.direct, ...extra]` → `groups.direct`).
test('a round’s lit passes bind what their text reaches: the hit lighting’s groups with the round’s', () => {
  const { device, computePipelines } = fakeDevice()
  hardwareOwnRayKernels(device, WORD_LIGHT_FORMAT, NO_SCENE_MASKS, true)
  for (const [entry, text] of [
    ['litDirectOwn', DIRECT],
    ['litFinishOwn', FINISH],
    ['litReset', litCompactProgram()],
  ] as const) {
    const made = computePipelines.find(({ compute }) => compute.entryPoint === entry)!
    assert.deepEqual(layoutProblems(text, groupsOf(made), entry), [], entry)
  }
})

// Mutants: the round's hit lighting left out (its pixel's ray keeps the cards' light beside its block's lit one); the round's compaction over
// the rays sent whole (`grids.pending` → `grids.triangleRays` in the round's `litCompactGroup`, `ownHitLighting`): the block's rays lit again, its pixels' not.
test('under the hit lighting each round lights its hits after its answer and before the next round’s trace, over the blocks it serves; elsewhere the rounds are as before', () => {
  const round = ['trace pending', 'answer pending']
  const lighting = [
    'reset',
    'compact pending',
    'args',
    'copy args',
    'directOwn args',
    'finishOwn args',
  ]
  const lighted = litRounds(true).image()
  assert.deepEqual(lighted.log, [
    'mark triangles',
    ...[1, 2, 3].flatMap(() => [...round, ...lighting]),
  ])
  assert.equal(lighted.compacted, 'pending', 'the compaction reads the blocks the round serves')
  const plain = ['mark triangles', ...[1, 2, 3].flatMap(() => round)]
  assert.deepEqual(litRounds(false).image().log, plain, 'no hit lighting: the stream of before')
  assert.deepEqual(
    litRounds(false, true).image().log,
    plain,
    'its kernels compiling: nothing is lit, the grid’s rays nor the own',
  )
})

// Mutants: the surface's hit lighting made ready in each round — what its groups are made over listed and compared three times an image for
// nothing; a round's compaction made with the list's groups — one made for every view, those that light no round too; a round's groups kept
// when the list's are made again — the rounds compacting a list that is the view's no longer; the hits' records not kept with the groups — a
// round's compaction bound to none.
test('a surface’s hit lighting is made ready once for its three rounds; a round’s compaction is made by the first image that lights a round, kept, and made again with the groups', () => {
  const view = litRounds(true)
  const first = view.image()
  assert.deepEqual(first.readied, [1, 2], 'once for the grid’s hits, once for the three rounds')
  assert.deepEqual(first.made, [0, 1], 'none for the grid’s hits alone')
  assert.equal(first.sameHits, true, 'over the hits’ records the grid’s compaction reads')
  assert.deepEqual(view.image().made, [1, 1], 'kept by the next image')
  view.grids.pending = { name: 'grown' }
  const grown = view.image()
  assert.equal(grown.compacted, 'grown', 'the list made again: the rounds compact the new one')
  assert.deepEqual(grown.made, [0, 1])
})

// Mutant: the pixels' textures spread whole into a lit pass's entries (`...pixels`) — the opaque surface's are the image's inputs, whose other
// members name no binding: a device refuses the group and no image is drawn.
test('each group the hit lighting makes binds what its layout declares: every binding once, no entry unnamed', () => {
  const view = litRounds(true)
  view.image()
  assert.ok(view.made.length >= 7, 'the compaction, the list’s, the two lit passes, the round’s')
  const bindings = (entries: readonly { binding: number }[]) =>
    entries.map(({ binding }) => binding).sort((a, b) => a - b)
  for (const { layout, entries } of view.made)
    assert.deepEqual(bindings(entries), bindings(layout.entries))
})
