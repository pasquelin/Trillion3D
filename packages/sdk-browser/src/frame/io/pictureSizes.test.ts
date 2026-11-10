// A picture that changed size takes a new slot of its atlas beside the one it draws (`reseatWebgpuTexture`), as the frame that went to copy it
// tells (`followPictureSize`). What may change while it waits for its turn, or during it, keeps the slot it draws, or takes none.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { quadScene } from '../backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { prepareWebgpuBackend } from '../prepare/prepare.ts'
import { disposeWebgpuPages } from './metrics.ts'
import { releaseWebgpuTexture, reseatWebgpuTexture } from './appendTexture.ts'
import { followPictureSize } from './pictureSizes.ts'
import { texture } from '../../materials/live/index.ts'
import { MANIFEST_IDENTITY } from '../../session/engine/pagesEngine.fixture.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** A prepared session of the quad wearing `maps`, what it refused, and how to run something at the first wait of the next append. */
async function session(maps: object) {
  installGpuGlobals()
  const { device } = fakeDevice(BACKEND)
  const scene = quadScene()
  Object.assign(scene.material as PageSurface, maps)
  const refused: string[] = []
  const rt = createWebgpuPagesRuntime({
    textureCaches: createTextureCaches(createPageCache()),
    ...scene,
    metadata: { ...scene.metadata, ...MANIFEST_IDENTITY },
    gpuDevice: device,
    maxResidentPages: 2,
    viewport: [32, 32],
    onContentRefused: (what) => refused.push(what),
  })
  await prepareWebgpuBackend(rt, device)
  const atFirstWait = (run: () => void) => {
    const caches = rt.context.textureCaches
    const ensure = caches.ensureLevels.bind(caches)
    caches.ensureLevels = (...args) => (run(), ensure(...args))
  }
  const close = async () => {
    await disposeWebgpuPages(rt)
    scene.geometry.dispose()
    scene.material.dispose()
  }
  return { rt, refused, atFirstWait, close }
}

const twoByTwo = () => ({ data: new Uint8Array(16), width: 2, height: 2 })

test('a picture that took another slot is listed again to the maps of its stack', async () => {
  const map = G.dataTexture(new Uint8Array(4), 1, 1),
    normal = G.dataTexture(new Uint8Array(4), 1, 1)
  const { rt, close } = await session({ map, normalMap: normal })
  try {
    const old = rt.vis.mapLayer.get(map)
    const textures = rt.vis.textures!
    const stack = textures.stack.bind(textures)
    const joined: { kind: string; slot: number }[] = []
    textures.stack = (joins) => (appendAll(joined, joins), stack(joins))
    map.image = twoByTwo()
    await reseatWebgpuTexture(rt, map, 'color')
    const slot = rt.vis.mapLayer.get(map)
    assert.notEqual(slot, old)
    assert.deepEqual(
      joined.map((join) => [join.kind, join.slot]),
      [
        ['color', slot],
        ['data', rt.vis.dataLayer.get(normal)],
      ],
    )
  } finally {
    await close()
  }
})

test('a picture let go of while it takes another slot takes none, and its slot is given back once', async () => {
  const map = G.dataTexture(new Uint8Array(4), 1, 1)
  const { rt, atFirstWait, close } = await session({ map })
  try {
    const textures = rt.vis.textures!
    let released = 0,
      appended = 0
    const [release, append] = [textures.release.bind(textures), textures.append.bind(textures)]
    textures.release = (...args) => (released++, release(...args))
    textures.append = (...args) => (appended++, append(...args))
    atFirstWait(() => releaseWebgpuTexture(rt, map, 'color'))
    map.image = twoByTwo()
    await reseatWebgpuTexture(rt, map, 'color')
    assert.equal(rt.vis.mapLayer.has(map), false)
    assert.deepEqual([appended, released], [0, 1])
  } finally {
    await close()
  }
})

for (const lost of [false, true])
  test(`a session ${lost ? 'whose device is lost' : 'closed while a picture takes its slot'} says no refusal, and asks no more`, async () => {
    const map = G.dataTexture(new Uint8Array(4), 1, 1)
    const { rt, refused, atFirstWait, close } = await session({ map })
    // A device lost refuses the append at once; a session closes at the reseat's first wait.
    let waits = 0
    atFirstWait(() => {
      waits++
      rt.closer.abort()
    })
    rt.run.lost = lost
    map.image = twoByTwo()
    followPictureSize(rt, map, 'color')
    await new Promise((settle) => setTimeout(settle, 20))
    await close()
    assert.equal(waits, lost ? 0 : 1)
    assert.deepEqual(refused, [])
  })

test('a video that lost its frame before its turn, or during it, keeps the slot it draws', async () => {
  const video = {
    videoWidth: 4,
    videoHeight: 4,
    readyState: 2,
    paused: true,
    ended: false,
    addEventListener() {},
  }
  const map = texture.video(video as unknown as HTMLVideoElement)
  const { rt, atFirstWait, close } = await session({ map })
  try {
    const old = rt.vis.mapLayer.get(map)
    Object.assign(video, { videoWidth: 0, videoHeight: 0, readyState: 0 })
    await reseatWebgpuTexture(rt, map, 'color')
    assert.equal(rt.vis.mapLayer.get(map), old, 'before its turn')
    Object.assign(video, { videoWidth: 8, videoHeight: 8, readyState: 2 })
    atFirstWait(() => void (video.readyState = 1))
    await reseatWebgpuTexture(rt, map, 'color')
    assert.equal(rt.vis.mapLayer.get(map), old, 'during its turn')
  } finally {
    await close()
  }
})
