// What a world tells its session is still on its way to it (`contentsArriving`, `EngineContext.arriving`), which the session's first
// image waits for: a change of the scene not seated yet, a pass of its resolution, what was handed to the session and not taken or
// refused yet — a terrain whose material's program compiles while the session opened among them (#1682) —; never a model still
// loading over the network, whose wait the indicator says while the image the scene holds is shown.
import test from 'node:test'
import assert from 'node:assert/strict'
import { contentsArriving } from './runtimeParts.ts'

type Parts = Parameters<typeof contentsArriving>[0]

/** A world's parts as `contentsArriving` reads them, nothing on its way unless `over` says. */
const partsOf = (
  over: { seatWanted?: boolean; running?: Promise<void> | null; inFlight?: boolean } = {},
) =>
  ({
    state: { seatWanted: over.seatWanted ?? false },
    resolves: { running: over.running ?? null },
    contents: { inFlight: over.inFlight ?? false },
    inputs: { flying: () => assert.fail('a model loading is not read') },
  }) as unknown as Parts

test('a world tells its session content is on its way while a change waits for its seat, its resolution runs, or a join flies', () => {
  assert.equal(contentsArriving(partsOf()), false, 'nothing on its way')
  assert.equal(contentsArriving(partsOf({ seatWanted: true })), true, 'a change not seated')
  assert.equal(contentsArriving(partsOf({ running: Promise.resolve() })), true, 'a resolution pass')
  assert.equal(contentsArriving(partsOf({ inFlight: true })), true, 'handed and not taken')
})
