// A world hears the writes of its sky's backdrop picture — a still world draws the picture a page
// rewrote —, that picture's alone: another one given, or the backdrop gone, the old one is not heard;
// a picture disposed is heard still, so written again it is shown. A drawn module that changes
// asks the lights to be written again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { texture } from '../../materials/live/index.ts'
import { createWorldModules } from './worldModules.ts'
import { statsParts } from '../../../../sdk-core/src/modules/stats/descriptor.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { canvasOf } from './engineWorld.fixture.ts'
import { createWorld } from './world.ts'
import { worldPartsOf } from './session.ts'

const NO_AIR = { atmosphere: false, sun: false, heightFog: false, clouds: false, skyLight: false }

test('the backdrop’s picture written asks a frame, the picture it shows alone', () => {
  let frames = 0
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    pictured: () => frames++,
  })
  const picture = () => texture.data(new Float32Array(4), 1, 1, 'rgba32f')
  const map = picture()
  modules.scene({ ...NO_AIR, backdrop: { map } })
  map.needsUpdate = true
  map.writeRows(0, 0)
  assert.equal(frames, 2, 'a write, and rows written')
  modules.scene({ ...NO_AIR, backdrop: { map, intensity: 2 } })
  map.needsUpdate = true
  assert.equal(frames, 3, 'heard once, a setting beside it changed')
  const other = picture()
  modules.scene({ ...NO_AIR, backdrop: { map: other } })
  map.needsUpdate = true
  assert.equal(frames, 3, 'the picture no longer shown is not heard')
  other.needsUpdate = true
  assert.equal(frames, 4)
  modules.scene(false)
  other.needsUpdate = true
  assert.equal(frames, 4, 'no sky, nothing heard')
  modules.scene({ ...NO_AIR, backdrop: { map } })
  modules.dispose()
  map.needsUpdate = true
  assert.equal(frames, 4, 'nothing heard once disposed')
})

test('the backdrop’s picture disposed is heard still: written again, a frame shows it', () => {
  let frames = 0
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    pictured: () => frames++,
  })
  const map = texture.data(new Float32Array(4), 1, 1, 'rgba32f')
  modules.scene({ ...NO_AIR, backdrop: { map } })
  map.dispose()
  assert.equal(frames, 0, 'its disposal asks none')
  map.needsUpdate = true
  map.writeRows(0, 0)
  assert.equal(frames, 2, 'a write, and rows written, after its disposal')
  modules.dispose()
  map.needsUpdate = true
  assert.equal(frames, 2, 'nothing heard once the world goes')
})

test('a world asks a frame when its backdrop’s picture is written', (t) => {
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const world = createWorld(canvasOf(gpu.device), { interactive: false, device: gpu.device })
  t.after(() => world.dispose())
  const map = texture.data(new Float32Array(4), 1, 1, 'rgba32f')
  world.scene.sky = { ...NO_AIR, backdrop: { map } }
  const asked = t.mock.method(worldPartsOf(world)!.runtime, 'invalidate')
  map.needsUpdate = true
  assert.equal(asked.mock.callCount(), 1)
  map.dispose()
  map.needsUpdate = true
  assert.equal(asked.mock.callCount(), 2, 'disposed, then written: the still view draws it')
})

// The stats are drawn, as the sky is: started, started again on parts that changed (they have no
// update hook) or stopped, they ask the lights to be written again; a word that changes nothing
// asks nothing.
test('the stats started, started again on other parts or stopped ask the lights to be written again', () => {
  let changes = 0
  const modules = createWorldModules({ canvas: {} as never, changed: () => void changes++ })
  modules.page.set('stats', true)
  modules.page.set('stats', true)
  assert.equal(changes, 1, 'started once; the same word again, nothing')
  modules.page.set('stats', { why: false })
  assert.equal(changes, 2, 'other parts: started again')
  modules.page.set('stats', false)
  assert.equal(changes, 3, 'stopped')
  modules.dispose()
})

test("`word` gives the page's own word as it wrote it, never another source's", () => {
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  const { page } = modules
  assert.equal(page.word('fog'), undefined, 'none written')
  page.set('fog', false)
  assert.equal(page.word('fog'), false)
  page.set('fog', true)
  assert.equal(page.word('fog'), true, 'every part at its default')
  page.set('effects', { bloom: false })
  assert.deepEqual(page.word('effects'), { bloom: false }, 'its parts')
  page.editor.set('effects', { motionBlur: false })
  page.editor.set('shadows', false)
  assert.deepEqual(page.word('effects'), { bloom: false }, "the editor's parts not in it")
  assert.equal(page.word('shadows'), undefined, "the editor's word is not the page's")
  page.clear('fog')
  assert.equal(page.word('fog'), undefined, 'cleared: none')
  modules.dispose()
})

test('a stats panel asked of a world disposed is refused as every call on its modules is, nothing written', () => {
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  modules.dispose()
  assert.throws(
    () => modules.openStats({ parts: statsParts(undefined) }),
    (error: { code?: string }) => error.code === 'MODULE_OFF',
  )
  assert.equal(modules.page.word('stats'), undefined, 'no word written')
})
