// What a session says is on its way to its images, for the report of a load (`openWatch.ts`): each
// source wired to it — its opening's programs, its engine, its pages read, its families' code, a wait
// for its pages drawing —, read without starting anything.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { sessionHandle } from '../gpu/core/sessionHandle.ts'
import { track } from '../lighting/deferred/compileLedger.ts'
import { createExplorerSession } from './session.ts'
import { familiesOnTheirWay } from './familyUse.ts'
import { sessionOnItsWay } from '../frame/schedule/onItsWay.ts'
import { families } from './host/families.ts'
import { engineWorld } from './world/engineWorld.fixture.ts'
import type { Waited } from './openWatch.ts'

test('a session opening says the programs that compile on its device, to the console and to its world', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const told = t.mock.method(console, 'info', () => {})
  const { device } = fakeDevice()
  track(sessionHandle(device, '@t3d:1').device, new Promise(() => {}), false, 'water')
  let read: (() => readonly Waited[]) | undefined
  const { opening } = createExplorerSession(
    { manifestUrl: '', gpuDevice: device, onOpeningWaits: (compiling) => void (read = compiling) },
    'world',
  )
  t.mock.timers.tick(10_000)
  opening.done()
  assert.match(String(told.mock.calls[0]?.arguments[0]), /programs compiling: water$/)
  assert.deepEqual(read?.(), [{ what: 'programs compiling: water', done: 0 }])
})

test('a family’s code is said while it downloads, and reading it starts none', (t) => {
  const held = { particles: [{}] } as unknown as Parameters<typeof familiesOnTheirWay>[0]
  const get = t.mock.method(families.particles, 'get', () => undefined)
  assert.deepEqual(familiesOnTheirWay(held), [], 'not asked: not on its way')
  assert.equal(get.mock.callCount(), 0)
  t.mock.method(families.particles, 'downloading', () => true)
  assert.deepEqual(familiesOnTheirWay(held), ['the code of the particles family'])
  assert.deepEqual(familiesOnTheirWay({}), [], 'one no frame draws with is not waited for')
  assert.equal(get.mock.callCount(), 0)
})

test('the pages a session reads are said with those landed, after its engine’s waits', () => {
  type Given = Parameters<typeof sessionOnItsWay>
  const stats = { loading: 0, loaded: 9 },
    engine = { onItsWay: () => [{ what: 'lit', done: 0 }] },
    said = () =>
      sessionOnItsWay(engine, { stats: () => stats } as Given[1], {}, { running: undefined })
  assert.deepEqual(said(), [{ what: 'lit', done: 0 }])
  stats.loading = 2
  assert.deepEqual(said().slice(1), [{ what: 'pages loading', done: 9 }])
})

test('an open session says its engine’s waits, its families’ and the images of a wait for its pages', async (t) => {
  const particles = [] as unknown as NonNullable<
    Parameters<typeof familiesOnTheirWay>[0]['particles']
  >
  const { scene, runtime, said } = engineWorld(t, undefined, undefined, { given: { particles } })
  scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  assert.ok(await runtime.drawable(), `a session draws: ${said.failed}`)
  const session = runtime.explorer!
  const words = () => session.onItsWay().map(({ what }) => what)
  await session.awaitPages()
  assert.deepEqual(words(), [], 'its pages in: nothing on its way')
  const seen = new Set<string>()
  const { flush } = session.engine
  t.mock.method(session.engine, 'flush', (...given: Parameters<typeof flush>) => {
    for (const what of words()) seen.add(what)
    return flush(...given)
  })
  await session.awaitPages()
  assert.ok(seen.has('the images of a wait for its pages'), [...seen].join())
  const drawing = session.captureView(8, 8)
  assert.ok(words().includes('a capture drawing'), words().join())
  await drawing
  t.mock.method(families.particles, 'downloading', () => true)
  ;(particles as unknown as object[]).push({})
  assert.ok(words().includes('the code of the particles family'), words().join())
})
