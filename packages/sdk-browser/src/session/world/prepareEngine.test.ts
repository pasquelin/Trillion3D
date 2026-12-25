// The engine prepared before any world (`prepareEngine`): the engine's one device asked at once and
// every program a world of the same options draws its first image with compiled on it, through the
// device's caches; a world created once it is ready compiles none again, one created while it runs
// finds what landed and joins what is in flight. The device is kept, no world drawing, until a world
// takes it — then the rules of every world's device — or until the page hides; a second call
// prepares nothing more; a preparation in flight holds it as a world does. What it holds for the
// first session is let go by a session opened while it ran. On the engine's own worlds over the mock
// device (`prepareEngine.fixture.ts`); the levels it compiles at are `prepareEngineLevels.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../host/families.ts'
import { until } from '../../geometry/streaming/eventually.fixture.ts'
import { LINGER_MS } from '../../gpu/core/pipelineCache.ts'
import {
  ANSWER_MS,
  OPTIONS,
  boxWorld,
  compiled,
  preparedPage,
  programsOf,
  underWay,
} from './prepareEngine.fixture.ts'
import { DEVICE_REST_MS, heldUntilOpened } from './sharedDevice.ts'
import { prepareEngine } from './prepareEngine.ts'
import { stepUntil, turns } from '../../../../../tests/kit/turns.ts'

for (const [when, waitMs] of [
  ['once the engine is prepared', 0],
  ['past the time a pipeline let go lingers', LINGER_MS + 100],
] as const)
  test(`the prepared engine holds its device and programs alone; a world created ${when} compiles none again`, async (t) => {
    const { gpu, page } = preparedPage(t)
    await prepareEngine(OPTIONS).ready
    const gone = new Set<object>(gpu.destroyed)
    // The canvas's own textures aside, which its page holds: every one the engine made has a label.
    const held = [...gpu.buffers, ...gpu.textures].filter((made) => made.label && !gone.has(made))
    assert.deepEqual(held, [], 'nothing held but the device and its programs')
    await new Promise((waited) => setTimeout(waited, waitMs))
    const prepared = programsOf(gpu)
    assert.ok(prepared.length > 20, `the preparation compiled the programs: ${prepared.length}`)
    const world = boxWorld(t, gpu)
    await world.awaitPages()
    await compiled(gpu.device)
    assert.deepEqual(programsOf(gpu).slice(prepared.length), [], 'every program found made')
    world.dispose()
    page.show('hidden')
  })

// Mutant: `warmOpening` dropped from `preparationOn`, red: the session's code alone is asked.
test('all an opening loads is asked while the session’s code is still on its way to the preparation', async (t) => {
  const { page } = preparedPage(t)
  const asked: string[] = []
  for (const name of ['webgpu', 'pageInstall'] as const)
    t.mock.method(families[name], 'get', () => void asked.push(name))
  let refuse = (_: Error) => {}
  const load = t.mock.method(
    families.session,
    'load',
    () => new Promise((_, failed) => (refuse = failed)),
  )
  const { ready } = prepareEngine(OPTIONS)
  await until(() => load.mock.callCount() > 0)
  assert.deepEqual(asked, ['webgpu', 'pageInstall'])
  refuse(new Error('no code'))
  await ready
  page.show('hidden')
})

test('the prepared device is kept, no world drawing, until a world takes it; then a world’s rules', async (t) => {
  const { gpu, page, asked, given } = preparedPage(t)
  await prepareEngine(OPTIONS).ready
  assert.equal(asked.devices, 1, 'the device asked before any world')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.timers.tick(DEVICE_REST_MS * 6)
  assert.ok(!given(), 'kept past the rest of a device no world draws on')
  t.mock.timers.reset()
  const world = boxWorld(t, gpu)
  await world.awaitPages()
  assert.equal(asked.devices, 1, 'the world draws on the device prepared')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  world.dispose()
  assert.ok(!given(), 'resting after the last world')
  t.mock.timers.tick(DEVICE_REST_MS)
  assert.ok(given(), 'given back once its rest ran out, as any world’s device')
  t.mock.timers.reset()
  page.show('hidden')
})

test('the prepared device is given back as the page hides; prepared again once shown', async (t) => {
  const { page, asked, given } = preparedPage(t)
  await prepareEngine(OPTIONS).ready
  page.show('hidden')
  assert.ok(given(), 'given back as the page hides')
  const hidden = prepareEngine(OPTIONS)
  await new Promise((turn) => setTimeout(turn, 5))
  assert.equal(asked.devices, 1, 'none asked while the page is hidden')
  page.show('visible')
  await hidden.ready
  assert.equal(asked.devices, 2, 'asked once the page is shown')
  page.show('hidden')
})

test('prepared twice, the engine prepares once', async (t) => {
  const { gpu, page, asked } = preparedPage(t)
  const first = prepareEngine(OPTIONS)
  assert.equal(prepareEngine(OPTIONS), first, 'the preparation under way')
  await first.ready
  const prepared = programsOf(gpu).length
  assert.equal(prepareEngine(OPTIONS), first, 'the preparation done')
  await prepareEngine().ready
  assert.equal(programsOf(gpu).length, prepared, 'no program compiled again')
  assert.equal(asked.devices, 1, 'one device asked')
  page.show('hidden')
})

test('a world created while the engine prepares finds what landed and joins what is in flight', async (t) => {
  const { gpu, page } = preparedPage(t)
  const preparation = prepareEngine(OPTIONS)
  await underWay(gpu)
  const asked = programsOf(gpu).length
  assert.ok(asked >= 20, 'the preparation is under way')
  const world = boxWorld(t, gpu)
  await world.awaitPages()
  await preparation.ready
  await compiled(gpu.device)
  const programs = programsOf(gpu)
  const twice = programs.filter((program, at) => programs.indexOf(program) !== at)
  assert.ok(programs.length > asked, 'compiles asked after the world was created')
  assert.deepEqual(twice, [], 'no program compiled twice')
  world.dispose()
  page.show('hidden')
})

test('a session opened while the engine prepares lets go of what the preparation holds for it', async (t) => {
  const { gpu, page } = preparedPage(t)
  const preparation = prepareEngine(OPTIONS)
  await underWay(gpu)
  const world = boxWorld(t, gpu)
  await world.awaitPages() // its session opened on the device, the preparation still running
  await preparation.ready
  assert.equal(heldUntilOpened(gpu.device), 0, 'nothing held for a session already opened')
  world.dispose()
  page.show('hidden')
})

test('a preparation in flight holds the device: the last world disposed meanwhile rests it kept', async (t) => {
  const { gpu, page, given } = preparedPage(t)
  let settled = false
  const preparation = prepareEngine(OPTIONS)
  void preparation.ready.then(() => void (settled = true))
  await underWay(gpu)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  boxWorld(t, gpu).dispose() // a page that navigates: its world gone while the engine prepares
  t.mock.timers.tick(DEVICE_REST_MS)
  assert.ok(!given(), 'kept past the rest while the preparation runs')
  assert.ok(!settled, 'the preparation still runs')
  await stepUntil(
    () => settled,
    10_000,
    () => {
      t.mock.timers.tick(ANSWER_MS)
      return turns(1)
    },
  )
  assert.ok(settled, 'the preparation ended')
  t.mock.timers.tick(DEVICE_REST_MS * 6)
  assert.ok(!given(), 'then kept until a world takes it')
  t.mock.timers.reset()
  page.show('hidden')
  assert.ok(given(), 'or the page hides')
})
