// The own rays of the outlines under the hit lighting (`ownRaysWgsl.ts`): each round's hits lit as the block's ray's are, by the hit lighting's
// own passes over the round's list (`litDirectOwn`, `litFinishOwn`, `litOwnTexel`, the shipped WGSL run in JavaScript by `shaderRun`), compiled
// with the own rays on the scene stage's program (`hardwareOwnRayKernels`), and encoded in each round between its answer and the next round's
// trace (`dispatchOwnRays`, `encodeHitLighting`): the four pixels of a block under one light law.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { layoutProblems } from '../../../gpu/core/wgslLayoutMatch.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { NO_SCENE_MASKS } from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import {
  LIT_COMPACT_BINDINGS as C,
  litCompactProgram,
} from '../../../lighting/reflections/hitLighting/litWgsl.ts'
import { hardwareOwnRayKernels } from '../reflectionPipelines.ts'
import { reflectionTraceShader } from './trace.ts'
import { dispatchOwnRays } from './traceEncode.ts'

installGpuGlobals()

const program = (lit: 'direct' | 'finish') =>
  reflectionTraceShader(false, true, 'none', WORD_LIGHT_FORMAT, undefined, NO_SCENE_MASKS, lit)
const DIRECT = program('direct')
const FINISH = program('finish')

/** Block (1, 2), listed as the list's one entry; the round's pixel (3, 4) of it, which owns the texel (9, 1). */
const BLOCK = [1, 2]
const ENTRY = [1 | (2 << 16), 0]
const PIXEL = [3, 4]
const SLOT = [9, 1]
const texel = (go: boolean) => ({ coord: PIXEL, at: SLOT, go })
/** The record of grid texel g, a number that tells it: (1, 2) is 201. */
const recordOf = (g: number[]) => g[0]! + 100 * g[1]!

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
test('a round lights the ray of the pixel it serves, in the texel that pixel owns; none where the pixel lies past the viewport or cast no ray this round', () => {
  assert.deepEqual(ownTexel(true, 0x3e800000), { coord: PIXEL, at: SLOT, go: true })
  assert.equal(ownTexel(false, 0x3e800000).go, false, 'past the viewport')
  assert.equal(ownTexel(true, 0xbf800000).go, false, 'no ray this round')
})

/** What the second pass writes and reads for the list's one entry, the grid's (`litFinish`) or a round's (`litFinishOwn`, its trace `own`). */
function finished(entry: 'litFinish' | 'litFinishOwn', own = texel(true)) {
  const calls: unknown[][] = []
  const hits = new Array(210).fill(0)
  hits[recordOf(BLOCK) + 1] = 0x40800000
  shaderRun<Record<typeof entry, (thread: number[], groups: number[]) => void>>(FINISH, [entry], {
    flatIndex: () => 0,
    litList: { count: 1 },
    litSorted: [ENTRY],
    litRadiance: [[0, 0, 0, 0]],
    reflectionHits: hits,
    traceOut: undefined,
    reflectionOrigin: [0, 0, 0],
    reflectionPickedPixel: () => [2, 4],
    litOwnTexel: () => own,
    litSlot: (g: number[]) => (calls.push(['slot', g]), 0),
    litUnpack: () => [0, 0, 0, 1],
    litTraceOf: (t: { at: number[] }) => (
      calls.push(['ray', t.at]),
      { own: { P: [0, 0, 0] }, R: [0, 0, 1], cone: 0.001, ray: { origin: [0, 0, 0] } }
    ),
    reflectionHitAt: (g: number[]) => (calls.push(['record', g]), recordOf(g)),
    octDecode: () => [0, 0, 1],
    unpack2x16snorm: () => [0, 0],
    litResolve: (_slot: number, _R: number[], _hit: unknown, look: { coord: number[] }) => (
      calls.push(['draws', look.coord]),
      [1, 1, 1]
    ),
    reflectionSeenAt: (radiance: number[]) => radiance,
    makeFinite3: (c: number[]) => c,
    reflectionAnswerMoves: () => false,
    freshPack: () => 'lit',
    textureStore: (_: unknown, at: number[]) => calls.push(['answer', at]),
  })[entry]([0, 0, 0], [1, 1, 1])
  return calls
}

// Mutants: the round's second pass over the grid's trace (`litGridTexel` in `litFinishOwn`) — the block's ray lit again, its pixel's answer
// left the cards'; the answer written at the block's texel (`vec2i(g)`) — the block's ray overwritten by its pixel's.
test('a round’s second pass writes the lit answer of its pixel’s ray in that pixel’s texel, its draws that texel’s, the record and radiance its block’s; the grid’s pass its block’s texel', () => {
  assert.deepEqual(finished('litFinishOwn'), [
    ['slot', BLOCK],
    ['ray', SLOT],
    ['record', BLOCK],
    ['slot', BLOCK],
    ['draws', SLOT],
    ['answer', SLOT],
  ])
  assert.deepEqual(
    finished('litFinish').filter(([what]) => what === 'answer' || what === 'ray'),
    [
      ['ray', BLOCK],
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

// Mutant: the round's group left out of the layouts of a round's lit passes (`[...groups.direct, round]` → `groups.direct`).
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

/** What a pass records of the own rays of blocks of 2 × 2 (`dispatchOwnRays`), the image's hit lighting run where `lighting`, the own rays'
 *  round kernels where `kernels`: each dispatch by its pipeline, and the list it runs over; and the group the round's compaction reads. */
function encoded(lighting: boolean, kernels = lighting) {
  const named = (name: string) => ({ name })
  const [TRIANGLES, PENDING, ARGS] = ['triangles', 'pending', 'args'].map(named)
  const device = {
    createBindGroupLayout: (d: unknown) => d,
    createBindGroup: (d: unknown) => d,
    createBuffer: () => ({ destroy() {} }),
    queue: { writeBuffer() {} },
  }
  const list = { dispatch: 'args', copy: 'copy', sortArgs: 'sortArgs', sort: 'sort' }
  const own = { reset: 'reset', compact: 'compact', list, direct: 'directOwn', finish: 'finishOwn' }
  const resources = { args: ARGS, materials: { createView: () => ({}) } }
  const grids = {
    triangleRays: TRIANGLES,
    pending: PENDING,
    lit: () => resources,
    hits: () => ({}),
  }
  const run = {
    reflection: { device, grids },
    inputs: { lightProfile: {}, fog: {}, hit: {}, rays: { views: {}, sceneTrace: {} } },
    lit: lighting
      ? {
          kernels: { light: WORD_LIGHT_FORMAT },
          bucket: false,
          vertices: 1,
          grid: { encode() {} },
        }
      : undefined,
    block: [2, 2],
    grid: [4, 4],
  }
  const stage = {
    mark: () => 'mark',
    hit: () => 'trace',
    answer: () => 'answer',
    lit: kernels ? own : undefined,
  }
  const log: string[] = []
  const seen: { pipeline: string; compaction?: { entries: GPUBindGroupEntry[] } } = { pipeline: '' }
  const pass = {
    setPipeline: (next: string) => void (seen.pipeline = next),
    setBindGroup: (at: number, group: never) => {
      if (at === 0 && seen.pipeline === 'compact') seen.compaction = group
    },
    dispatchWorkgroups: () => void log.push(seen.pipeline),
    dispatchWorkgroupsIndirect: (over: { name: string }) =>
      void log.push(`${seen.pipeline} ${over.name}`),
  }
  const traced = { groups: { maskedScene: {}, scene: {} } }
  const groups = { hits: {}, own: {} }
  dispatchOwnRays(
    pass as never,
    run as never,
    stage as never,
    traced as never,
    groups as never,
    'opaque',
  )
  const entry = seen.compaction?.entries.find(({ binding }) => binding === C.pending)
  const read = (entry?.resource as GPUBufferBinding | undefined)?.buffer
  return { log, compacted: (read as unknown as { name: string } | undefined)?.name }
}

// Mutants: the round's hit lighting left out (its pixel's ray keeps the cards' light beside its block's lit one); the round's compaction over
// the rays sent whole (`compactOver(own.triangleRays)`): the block's rays lit again, its pixels' not.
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
  const lighted = encoded(true)
  assert.deepEqual(lighted.log, [
    'mark triangles',
    ...[1, 2, 3].flatMap(() => [...round, ...lighting]),
  ])
  assert.equal(lighted.compacted, 'pending', 'the compaction reads the blocks the round serves')
  const plain = ['mark triangles', ...[1, 2, 3].flatMap(() => round)]
  assert.deepEqual(encoded(false).log, plain, 'no hit lighting: the stream of before')
  assert.deepEqual(
    encoded(false, true).log,
    plain,
    'its kernels compiling: nothing is lit, the grid’s rays nor the own',
  )
})
