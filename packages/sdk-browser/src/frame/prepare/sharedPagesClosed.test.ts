// A world closed while it sits on the texture pages another world holds (`joinTextures.ts`) leaves
// no seat behind: the other world draws on, and the pages go with the last world that read them. One
// closed while it opens the pages another world waits for leaves that world to open its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { failures, openWorld, pages, picture, world } from './sharedPages.fixture.ts'

test('a world closed while it takes its textures on shared pages leaves no seat behind', async () => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const map = picture(),
    other = picture()
  const a = await world(gpu, G.basicSurface({ color: 0xffffff, map }))
  const residency = a.rt.vis.textures!.residency
  let closing: Promise<void> | undefined
  // The second world wears a texture of its own beside the shared one: closed at its first wait.
  const b = openWorld(gpu, G.basicSurface({ color: 0xffffff, map, emissiveMap: other }), (rt) => {
    const caches = rt.context.textureCaches
    const ensure = caches.ensureLevels.bind(caches)
    caches.ensureLevels = (...args) => {
      closing ??= b.close()
      return ensure(...args)
    }
  })
  await assert.rejects(b.backend.prepare(), { name: 'AbortError' })
  await closing
  assert.equal(residency.seats, 1, 'its seat left the pages')
  await a.draw(2)
  assert.equal(failures(a), 0, 'the first world draws on')
  assert.ok(!a.rt.vis.textures!.color.textures[a.slot(map)!].retired, 'its texture still resident')
  await a.close()
  assert.deepEqual(pages(gpu), [], 'the last world gone, every page given back')
})

test('a world closed while it opens the pages another waits for leaves that one to open its own', async () => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const map = picture()
  let reached!: () => void
  const waiting = new Promise<void>((resolve) => (reached = resolve))
  // The second world says it reached its textures as it takes them: it then waits on the opening.
  const b = openWorld(gpu, G.basicSurface({ color: 0xffffff, map }), (rt) => {
    const say = rt.diag.engineDiagnostic
    rt.diag.engineDiagnostic = (phase, ...rest) => (
      phase === 'material-textures' && reached(),
      say(phase, ...rest)
    )
  })
  let second: Promise<void> | undefined, closing: Promise<void> | undefined
  // The first opens the pages and the second prepares meanwhile; once it waits, the first closes.
  const a = openWorld(gpu, G.basicSurface({ color: 0xffffff, map }), (rt) => {
    const caches = rt.context.textureCaches
    const ensure = caches.ensureLevels.bind(caches)
    caches.ensureLevels = (...args) => {
      second ??= b.backend.prepare()
      return waiting.then(() => ((closing ??= a.close()), ensure(...args)))
    }
  })
  await assert.rejects(a.backend.prepare(), { name: 'AbortError' })
  await closing
  await second
  await b.draw()
  assert.equal(failures(b), 0, 'the second world opened its own pages, and draws on them')
  assert.ok(!b.rt.vis.textures!.color.textures[b.slot(map)!].retired, 'its texture resident')
  await b.close()
  assert.equal(pages(gpu).length, 0, 'the last world gone, every page given back')
})
