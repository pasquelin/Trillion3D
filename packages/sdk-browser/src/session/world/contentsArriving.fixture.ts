// What the tests of what a world tells its session is on its way (`contentsArriving.test.ts`,
// `contentsArrivingRounds.test.ts`) read: a flight, a world's parts, a mesh at a place, a world
// whose resolution runs, and the view band 1 they test against.
import assert from 'node:assert/strict'
import type { contentsArriving } from './contentsArriving.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

type Parts = Parameters<typeof contentsArriving>[0]

/** A flight handed to the session, settled by `land`. */
export function flight() {
  const { promise: done, resolve: land } = createDeferred<void>()
  return { done, land }
}

/** A world's parts as `contentsArriving` reads them, nothing on its way: `world` moves them as its scene would. */
export function worldOf() {
  const world = {
    state: { seatWanted: false, rounds: 0, seats: 0 },
    resolves: { running: null as Promise<void> | null },
    flights: new Set<Promise<void>>(),
    reading: false,
    contents: {
      get joining() {
        return world.flights.size ? Promise.all(world.flights) : undefined
      },
    },
    inputs: { flying: () => assert.fail('a model loading is not read') },
  }
  return { world, parts: world as unknown as Parts }
}

/** The promise callbacks run: what a flight's landing settles. */
export const turn = () => turns(1)

/** A mesh as `meshWorldBox` reads it: a 2 m box at `(x, 0, z)`, its world matrix a translation. */
export function meshAt(x: number, z: number) {
  const box = { min: { x: -1, y: -1, z: -1 }, max: { x: 1, y: 1, z: 1 } }
  const elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, z, 1]
  return { geometry: { boundingBox: box }, matrixWorld: { elements }, updateWorldMatrix() {} }
}

/** A world whose resolution runs, its read and the meshes asked for its next round listed: `read` the
 *  round under way's, `asked` what waits for the next. */
export function resolvingWorld() {
  const { world, parts } = worldOf()
  const lists = { read: new Set<object>(), asked: new Set<object>() }
  Object.defineProperty(world.contents, 'reading', { get: () => lists.read })
  Object.defineProperty(world.contents, 'toRead', { get: () => lists.asked })
  world.resolves.running = Promise.resolve()
  return { world, parts, lists }
}
/** Band 1: a box ahead along −Z. */
export const aheadOnly = (box: ArrayLike<number>) => box[2] < 0
