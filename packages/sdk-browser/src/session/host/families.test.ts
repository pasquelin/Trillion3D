import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { effect } from '../../../../sdk-core/src/world/effect/index.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { worldPhysicsAlone } from '../../physics/kit.fixture.ts'
import { worldDiagnostic } from '../world/handles.ts'
import { frameWaits } from '../familyUse.ts'
import { families, familyNotices, familyRefusals } from './families.ts'
import { onDemand } from './onDemand.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { worldNoticeListeners } from '../../diagnostic/world/worldNotices.ts'

const turn = () => new Promise((wake) => setImmediate(wake))

/** `name`'s entry of the table in place of the real one for this test, loaded by `load`, its
 *  refusals told as the table tells them. */
function standIn<N extends keyof typeof families>(t: TestContext, name: N, load: () => unknown) {
  const real = families[name]
  families[name] = onDemand(name, load as never, (error) =>
    familyRefusals.emit(error),
  ) as (typeof families)[N]
  t.after(() => void (families[name] = real))
}

/** What a frame on a chain with one pass waits for: its family, `undefined` once arrived. */
function chainFrame() {
  const effects = new EffectChain()
  effects.add(effect.bloom())
  return () => frameWaits({ effects })
}

test('a family whose import fails once arrives, and the frame that needs it draws it', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null)) // its origin answers
  let imports = 0
  standIn(t, 'effects', async () => {
    if (++imports === 1)
      throw new TypeError('Failed to fetch dynamically imported module: https://cdn.example/x.js')
    return {}
  })
  const diagnostic = worldDiagnostic(() => null)
  t.after(() => diagnostic.close())
  const waits = chainFrame()
  assert.ok(waits(), 'the frame waits for the chain')
  await families.effects.settled()
  assert.deepEqual([imports, waits(), diagnostic.handle.error], [2, undefined, null], 'drawn')
})

test('a family that never loads is named on the world, and no frame draws without it', async (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] }) // the next round's wait, never over
  standIn(t, 'effects', () => Promise.reject(new Error('CHUNK_MISSING')))
  const diagnostic = worldDiagnostic(() => null)
  t.after(() => diagnostic.close())
  const closed = worldDiagnostic(() => null)
  closed.close()
  const waits = chainFrame()
  waits()
  await turn()
  const error = diagnostic.handle.error
  assert.equal(error?.code, 'FAMILY_LOAD_FAILED')
  assert.equal(error?.details.family, 'effects')
  assert.match(String(error?.message), /^T3D-E090 FAMILY_LOAD_FAILED: the effects family/)
  assert.ok(waits(), 'the chain is never dropped: its frames wait')
  assert.equal(closed.handle.error, null, 'a closed world hears no more')
})

test('physics arrives through the same loader as the other families', async (t) => {
  t.mock.method(console, 'error', () => {})
  let imports = 0
  standIn(t, 'physics', () => (imports++, Promise.reject(new Error('CHUNK_MISSING'))))
  const runtime = { invalidate() {}, explorer: null }
  const physics = worldPhysicsAlone(runtime, new Group(), () => new Camera('perspective'))
  physics.handle.enabled = true
  await turn()
  assert.equal(imports, 1, 'its module at fault: one import')
  assert.equal(physics.handle.error?.code, 'FAMILY_LOAD_FAILED')
  assert.equal(physics.handle.error?.details.family, 'physics')
  assert.equal(physics.handle.enabled, false, 'a simulation that could not start is off')
})

// A family nothing drawn depends on — the run-time assemblies, whose merges only draw faster —
// refused: the image is right without it. Before, its refusal was the world's error
// (`FAMILY_LOAD_FAILED` on `world.diagnostic.error`), though the world drew all it was asked.
test('a family the image is right without, refused, is a warning notice of the world, never its error', async (t) => {
  t.mock.method(console, 'error', () => {})
  const heard: { phase: string; context: Record<string, unknown> }[] = []
  const stop = worldNoticeListeners.subscribe((notice) => void heard.push(notice))
  t.after(stop)
  const hearing = familyNotices.size
  const diagnostic = worldDiagnostic(() => null)
  const refusal = new EngineError('FAMILY_LOAD_FAILED', 'the run-time assemblies did not load', {
    family: 'run-time assemblies',
  })
  familyNotices.emit(refusal)
  await new Promise((resolve) => setTimeout(resolve, 10))
  diagnostic.close()
  assert.equal(diagnostic.handle.error, null, 'no error')
  const notice = heard.find(({ phase }) => phase === 'family-load-failed')
  assert.deepEqual(notice?.context, {
    kind: 'warning',
    code: 'FAMILY_LOAD_FAILED',
    family: 'run-time assemblies',
  })
  assert.equal(familyNotices.size, hearing, 'a closed world hears no more')
})
