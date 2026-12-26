import test from 'node:test'
import assert from 'node:assert/strict'
import { worldDiagnostic } from './handles.ts'
import type { MeasuredWorld } from '../explorer.ts'
import type { FrameInspection } from '../../diagnostic/inspection/types.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { NEVER } from '../../diagnostic/time/gpu/cadence.ts'
import { DIAGNOSTICS, type DiagnosticMode } from '../../../../sdk-core/src/diagnostic/views.ts'
import { createExplorerDiagnosticApi, diagnosticRefusal } from '../../api/diagnosticApi.ts'
import type { Engine } from '../engine/types.ts'
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import { worldChain } from './runtimeParts.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'

/** A session that records the modes put on it and refuses the ones in `refused`. */
function session(refused: string[] = []) {
  const put: string[] = []
  const opened = {
    diagnostics: { beauty: {}, xray: {}, clusters: {} },
    setDiagnostic(mode: string) {
      if (refused.includes(mode)) throw new Error(`${mode} unavailable`)
      put.push(mode)
    },
  }
  return { opened: opened as unknown as MeasuredWorld, put }
}

test('an unknown mode is said once on the console, naming the modes, and ignored', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const { handle } = worldDiagnostic(() => null)
  handle.mode = 'clusters'
  handle.mode = undefined as never
  handle.mode = undefined as never
  handle.mode = 'finished'
  assert.equal(handle.mode, 'clusters')
  assert.equal(warned.mock.callCount(), 2)
  assert.match(String(warned.mock.calls[0].arguments[0]), /unknown mode undefined; one of beauty,/)
  assert.match(String(warned.mock.calls[1].arguments[0]), /"finished".*triangles/)
})

test("a mode removed, unknown or not offered here is refused alike by the session's setDiagnostic and world.diagnostic.mode, each keeping its mode", (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const shown: string[] = [],
    set: string[] = []
  const engine = { setDiagnostic: (mode: string) => shown.push(mode) } as unknown as Engine
  const api = createExplorerDiagnosticApi({
    ...{ check() {}, engine, setMode: (mode) => set.push(mode) },
    setHlodCell() {},
  })
  const { handle } = worldDiagnostic(() => null)
  handle.mode = 'triangles'
  const offered = Object.keys(DIAGNOSTICS) as DiagnosticMode[]
  const unavailable = offered.find((mode) => !DIAGNOSTICS[mode].available)!
  // `pages` was a view mode once; `toString` is no mode, though every object has it.
  for (const mode of ['pages', 'toString', unavailable]) {
    const refusal = diagnosticRefusal(mode)!
    assert.match(
      refusal,
      mode === unavailable ? /unavailable: \w/ : /^unknown mode ".+"; one of beauty,/,
    )
    assert.throws(
      () => api.setDiagnostic(mode as DiagnosticMode),
      (error: Error) => error.constructor === Error && error.message === refusal,
      `${mode}: the session refuses it in words, no TypeError`,
    )
    handle.mode = mode
    assert.equal(
      warned.mock.calls.at(-1)?.arguments[0],
      `[trillion3d] world.diagnostic.mode: ${refusal}`,
      `${mode}: the world says the same words`,
    )
  }
  assert.deepEqual([shown, set], [[], []], 'the session keeps its mode: the engine is told nothing')
  assert.equal(handle.mode, 'triangles', 'the world keeps its mode')
  assert.equal(diagnosticRefusal('triangles'), null)
})

test('a mode written before the session opens is put on it; one it refuses leaves beauty', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const early = worldDiagnostic(() => null)
  early.handle.mode = 'triangles'
  const { opened, put } = session()
  early.apply(opened)
  assert.deepEqual(put, ['triangles'])
  // Refused at the opening: the opening goes on, in the normal image, and says why.
  const refusing = worldDiagnostic(() => null)
  refusing.handle.mode = 'clusters'
  assert.doesNotThrow(() => refusing.apply(session(['clusters']).opened))
  assert.equal(refusing.handle.mode, 'beauty')
  assert.equal(warned.mock.callCount(), 1)
  // Refused by the open session: the mode in place is kept.
  const live = session(['clusters'])
  const open = worldDiagnostic(() => live.opened)
  open.handle.mode = 'triangles'
  open.handle.mode = 'clusters'
  assert.equal(open.handle.mode, 'triangles')
  assert.deepEqual(live.put, ['triangles'])
})

test('a session that fails to open is named on the handle until the next opening', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const diagnostic = worldDiagnostic(() => null)
  // Read through a function: a direct read after the null check narrows the getter to `never`.
  const error = () => diagnostic.handle.error
  assert.equal(error(), null)
  const lost = new Error('WEBGPU_LOST')
  diagnostic.failed(lost)
  assert.equal(error()?.code, 'WEBGPU_LOST')
  assert.equal(error()?.details.cause, lost, 'the error thrown is kept, stack included')
  assert.equal(logged.mock.calls[0]?.arguments[1], lost, 'and said on the console')
  // Only a documented code is taken from a message: any other word in capitals is a reason.
  diagnostic.failed(new Error('WEBGPU_UNAVAILABLE'))
  assert.equal(error()?.code, 'WEBGPU_UNAVAILABLE')
  diagnostic.failed(new Error('PAGE_HTTP_404'))
  assert.equal(error()?.code, 'SESSION_OPEN_FAILED')
  const thrown = new TypeError('x is undefined')
  diagnostic.failed(thrown)
  assert.equal(error()?.code, 'SESSION_OPEN_FAILED')
  assert.equal(error()?.details.cause, thrown)
  const named = new EngineError('PAGE_BUDGET', 'too many pages')
  diagnostic.failed(named)
  assert.equal(error(), named, 'a documented engine error is the one thrown')
  assert.equal(error()?.details.cause, undefined, 'with no cause of its own')
  // A new opening, tried or not (the scene emptied): the last failure no longer holds.
  diagnostic.opening()
  assert.equal(error(), null)
  diagnostic.apply(session().opened)
  assert.equal(error(), null)
})

test('a reader of the frame’s time that draws a still view asks the forced draws, a plain one not', async () => {
  const world = worldDiagnostic(() => null)
  const plain = await world.handle.time.open()
  assert.equal(world.time.drawStill.every, NEVER)
  const still = await world.handle.time.open({ drawStill: true })
  assert.equal(world.time.drawStill.every, 1)
  still.close()
  plain.close()
  assert.equal(world.time.drawStill.every, NEVER)
  world.close()
})

test('an inspection or a freeze asked before the session opens waits for it; a disposal answers null', async () => {
  const frozen: boolean[] = []
  const answer = { frame: 7 } as unknown as FrameInspection
  const opened = joined(session().opened, {
    freezeCut: (on: boolean) => frozen.push(on),
    inspectFrame: () => Promise.resolve(answer),
  }) as unknown as MeasuredWorld
  let asked = 0
  const early = worldDiagnostic(
    () => null,
    false,
    () => asked++,
  )
  early.handle.freeze = true
  const read = early.handle.inspect()
  assert.equal(asked, 2, 'each asks a frame')
  early.apply(opened)
  assert.deepEqual(frozen, [true])
  assert.equal(await read, answer)
  const closed = worldDiagnostic(() => null)
  const never = closed.handle.inspect()
  closed.close()
  assert.equal(await never, null)
  assert.equal(await closed.handle.inspect(), null)
})

test('an HLOD cell shown is put on the session and every one the world opens; a malformed one is refused', async () => {
  const shown: unknown[] = []
  const opened = joined(session().opened, {
    showHlodCell: (view: unknown) => shown.push(view),
  }) as unknown as MeasuredWorld
  let asked = 0
  const early = worldDiagnostic(
    () => null,
    false,
    () => asked++,
  )
  early.handle.hlodCell = { cell: 3, over: true }
  assert.equal(asked, 1, 'it asks a frame')
  assert.throws(() => (early.handle.hlodCell = { cell: -2 }), /hlodCell\.cell: a whole number/)
  assert.deepEqual(
    early.handle.hlodCell,
    { cell: 3, over: true },
    'refused, the view keeps its own',
  )
  early.apply(opened)
  assert.deepEqual(shown, [{ cell: 3, over: true }])
  const live = worldDiagnostic(() => opened)
  live.handle.hlodCell = null
  assert.deepEqual(shown, [{ cell: 3, over: true }, null])
  assert.equal(await live.handle.hlodCellInfo(0), null, 'a world drawing no chain')
  assert.equal(live.handle.hlodChain, false)
})

test('the HLOD chain is the one the world’s session draws, read in O(1); its cells read with the diagnostics', async () => {
  const chain = {
    parent: Int32Array.of(1, -1),
    level: Uint8Array.of(0, 1),
    actorLevel: Uint16Array.of(1, 2),
    actor: Uint8Array.of(1, 1),
  }
  const drawn: { hold?: WorldRootsHold } = {}
  const { handle } = worldDiagnostic(
    () => null,
    false,
    () => {},
    () => ({ models: [], chain: () => drawn.hold, assemblyOf: () => null }),
  )
  assert.equal(handle.hlodChain, false, 'no session: no chain')
  drawn.hold = { dag: {}, table: { chain }, pouredBy: async () => [0] } as never
  assert.equal(handle.hlodChain, true)
  // Its HLOD 0 cell at level 0 — its own rows — and at its actor's, and the cell above.
  assert.deepEqual(await handle.hlodCellsOf('house'), [
    { cell: 0, level: 0 },
    { cell: 0, level: 1 },
    { cell: 1, level: 2 },
  ])
  assert.deepEqual((await handle.hlodCellInfo(1))?.leaves, [0])
})

test('a world closed while an actor’s cells are read answers none', { timeout: 5000 }, async () => {
  // No session ever comes to read them: the hold answers its asker's end alone.
  const reading = createDeferred<void>()
  const pouredBy = (_: string, signal?: AbortSignal) =>
    new Promise<number[]>((_, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason))
      reading.resolve()
    })
  const chain = () => ({ dag: {}, table: { chain: {} }, pouredBy }) as never
  const { handle, close } = worldDiagnostic(
    () => null,
    false,
    () => {},
    () => ({ models: [], chain, assemblyOf: () => null }),
  )
  const asked = handle.hlodCellsOf('house')
  await reading.promise
  close()
  assert.deepEqual(await asked, [])
})

test('the chain a world reads follows the models its scene holds while a session runs, read again once its shape moved', () => {
  const flat = {} as WorldRootsHold,
    drawn = { dag: {} } as never as WorldRootsHold
  const roots = new Map<LoadedModel, WorldRootsHold[]>()
  const scene = { loaded: new Set<LoadedModel>(), shape: 0 }
  let open = false,
    read = 0
  const chain = worldChain(
    scene,
    () => open,
    (model) => (read++, roots.get(model)!),
  )
  /** A loaded model of `holds` entered the scene: its shape moved. */
  const enter = (...holds: WorldRootsHold[]) => {
    const model = {} as LoadedModel
    roots.set(model, holds)
    scene.loaded.add(model)
    scene.shape++
    return model
  }
  enter(flat)
  assert.equal(chain(), undefined, 'no session: no chain')
  open = true
  assert.equal(chain(), undefined, 'a model of no DAG draws none')
  // A model added to the running session draws its chain: the world reads it.
  const house = enter(flat, drawn)
  assert.equal(chain(), drawn)
  const reads = read
  for (let frame = 0; frame < 3; frame++) assert.equal(chain(), drawn)
  assert.equal(read, reads, 'nothing entered or left: no model read')
  scene.loaded.delete(house)
  scene.shape++
  assert.equal(chain(), undefined, 'its model gone, its chain goes with it')
})
