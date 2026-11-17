// What the tests of the hit lighting's second pass share (`ownRaysLit.test.ts`, `../hitLighting/litMover.test.ts`): the lit programs of the scene
// stage through the triangles, a block and the round's pixel of it, and the pass run in JavaScript (`shaderRun`) over a list of one entry.
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { NO_SCENE_MASKS } from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { reflectionTraceShader } from './trace.ts'

export const program = (lit: 'direct' | 'finish') =>
  reflectionTraceShader(false, true, 'none', WORD_LIGHT_FORMAT, undefined, NO_SCENE_MASKS, lit)
export const DIRECT = program('direct')
export const FINISH = program('finish')

/** Block (1, 2), listed as the list's one entry; the round's pixel (3, 4) of it, which owns the texel (9, 1). */
export const BLOCK = [1, 2]
export const ENTRY = [1 | (2 << 16), 0]
export const PIXEL = [3, 4]
export const SLOT = [9, 1]
export const texel = (go: boolean) => ({ coord: PIXEL, at: SLOT, go })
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
    reflectionSeenAt: (radiance: number[]) => radiance,
    makeFinite3: (c: number[]) => c,
    reflectionAnswerMoves: () => false,
    freshPack: (_light: unknown, _distance: unknown, moves: boolean) =>
      moves ? 'a mover’s' : 'lit',
    textureStore: (_: unknown, at: number[], packed: string) =>
      calls.push(packed === 'lit' ? ['answer', at] : ['answer', at, packed]),
  })[entry]([0, 0, 0], [1, 1, 1])
  return calls
}
