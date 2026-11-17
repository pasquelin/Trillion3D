// What the tests of the hit lighting's second pass share (`ownRaysLit.test.ts`, `../hitLighting/litMover.test.ts`): the lit programs of the scene
// stage through the triangles, a block and the round's pixel of it, and the pass run in JavaScript (`shaderRun`) over a list of one entry.
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { NO_SCENE_MASKS } from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { LIT_COMPACT_BINDINGS as C } from '../../../lighting/reflections/hitLighting/litWgsl.ts'
import { encodeHitLighting } from '../hitLighting/stage.ts'
import { reflectionTraceShader } from './trace.ts'
import { dispatchOwnRays } from './traceEncode.ts'

export const program = (lit: 'direct' | 'finish') =>
  reflectionTraceShader(false, true, 'none', WORD_LIGHT_FORMAT, undefined, NO_SCENE_MASKS, lit)
export const DIRECT = program('direct')
export const FINISH = program('finish')

/** Block (1, 2), listed as the list's one entry; the round's pixel (3, 4) of it, which owns the texel (9, 1). */
export const BLOCK = [1, 2]
export const ENTRY = [1 | (2 << 16), 0]
export const PIXEL = [3, 4]
export const SLOT = [9, 1]
export const texel = (go: boolean) => ({ coord: PIXEL, at: SLOT, draws: PIXEL, go })
/** The record of grid texel g, a number that tells it: (1, 2) is 201. */
export const recordOf = (g: number[]) => g[0]! + 100 * g[1]!

/** What the second pass writes and reads for the list's one entry, the grid's (`litFinish`) or a round's (`litFinishOwn`, its trace `own`), the first word of the hit's record `mark`: an answer told a mover's says so. */
export function finished(entry: 'litFinish' | 'litFinishOwn', own = texel(true), mark = 0) {
  const calls: unknown[][] = []
  const hits = new Array(210).fill(0)
  hits[recordOf(BLOCK)] = mark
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
    reflectionSeenAt: (radiance: number[], _at: unknown, _normal: unknown, coord: number[]) => (
      calls.push(['seen', coord]),
      radiance
    ),
    makeFinite3: (c: number[]) => c,
    reflectionAnswerMoves: () => false,
    freshPack: (_light: unknown, _distance: unknown, moves: boolean) =>
      moves ? 'a mover’s' : 'lit',
    textureStore: (_: unknown, at: number[], packed: string) =>
      calls.push(packed === 'lit' ? ['answer', at] : ['answer', at, packed]),
  })[entry]([0, 0, 0], [1, 1, 1])
  return calls
}

/** A view of blocks of 2 × 2 and what a pass records of an image of it (`image`) — the grid's hits lit where `lighting` (`encodeHitLighting`),
 *  then its own rays (`dispatchOwnRays`), their round kernels there where `kernels` —: each dispatch of the own rays by its pipeline and the
 *  list it runs over (`log`), the list a round's compaction reads (`compacted`), whether it reads the hits' records the grid's does (`sameHits`) and, after the grid's hits then after the rounds, how many
 *  times the surface's hit lighting was made ready (`readied`) and how many compactions over the rounds' list were made (`made`); and every bind group made, with its
 *  layout as declared (`made`, the view's). */
export function litRounds(lighting: boolean, kernels = lighting) {
  const named = (name: string) => ({ name })
  const made: { layout: { entries: { binding: number }[] }; entries: GPUBindGroupEntry[] }[] = []
  const device = {
    createBindGroupLayout: (d: unknown) => d,
    createBindGroup: (d: (typeof made)[number]) => (made.push(d), d),
    createBuffer: () => ({ destroy() {} }),
    queue: { writeBuffer() {} },
  }
  const list = { dispatch: 'args', copy: 'copy', sortArgs: 'sortArgs', sort: 'sort' }
  const opaque = { compact: 'compactGrid', list, direct: 'direct', finish: 'finish' }
  const own = { reset: 'reset', compact: 'compact', list, direct: 'directOwn', finish: 'finishOwn' }
  const resources = { args: named('args'), materials: { createView: () => ({}) } }
  const hits = {}
  let readied = 0
  const grids = {
    triangleRays: named('triangles'),
    pending: named('pending'),
    lit: () => resources,
    hits: () => (readied++, hits),
  }
  const run = {
    reflection: { device, grids },
    inputs: { lightProfile: {}, fog: {}, hit: {}, rays: { views: {}, sceneTrace: {} } },
    lit: lighting
      ? {
          kernels: { light: WORD_LIGHT_FORMAT, opaque },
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
  const bound = (group: { entries: GPUBindGroupEntry[] } | undefined, binding: number) =>
    (
      group?.entries.find((entry) => entry.binding === binding)?.resource as
        { buffer?: object } | undefined
    )?.buffer
  const listRead = (group?: { entries: GPUBindGroupEntry[] }) => bound(group, C.pending)
  const overPending = () => made.filter((group) => listRead(group) === grids.pending).length
  const image = () => {
    if (run.lit)
      encodeHitLighting(
        pass as never,
        run.lit as never,
        run.reflection as never,
        run.inputs as never,
        run.inputs.rays as never,
        'opaque',
        traced.groups as never,
        run.grid as never,
        {} as never,
      )
    const first = [readied, overPending()]
    log.length = 0
    dispatchOwnRays(
      pass as never,
      run as never,
      stage as never,
      traced as never,
      { hits: {}, own: {} } as never,
      'opaque',
    )
    return {
      log: [...log],
      compacted: (listRead(seen.compaction) as { name: string } | undefined)?.name,
      sameHits: bound(seen.compaction, C.hits) === hits,
      readied: [first[0], readied],
      made: [first[1], overPending()],
    }
  }
  return { image, grids, made }
}
