// A picture that changed size takes a new slot of its atlas beside the one it draws (`reseatWebgpuTexture`), as the frame that went to copy it
// tells (`followPictureSize`). What may change while it waits for its turn, or during it, keeps the slot it draws, or takes none. A model's image
// copied in place moves the scene of a session that holds it, and of no other (`followPictureMoved`).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { quadScene } from '../backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from '../backend/runtime.ts'
import { prepareWebgpuBackend } from '../prepare/prepare.ts'
import { disposeWebgpuPages } from './metrics.ts'
import { appendWebgpuTexture, releaseWebgpuTexture, reseatWebgpuTexture } from './appendTexture.ts'
import { followPictureMoved, followPictureSize } from './pictureSizes.ts'
import { pictureFits } from '../../materials/virtual/live.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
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

/** Whether `map`'s slot fits its picture now. */
const fits = (rt: WebgpuPagesRuntime, map: Texture) =>
  pictureFits(rt.vis.textures!.color.textures[rt.vis.mapLayer.get(map)!])

/** The turns asked so far have run, each to its end, a turn asked at the end of one included. */
async function turnsRun(rt: WebgpuPagesRuntime) {
  for (let turn = 0; turn < 4; turn++) {
    await rt.layout.growing?.catch(() => {})
    await new Promise((settle) => setImmediate(settle))
  }
}

test('a picture that moved during its turn is followed at the end; one whose turn ended short, unmoved, waits for its record to move', async () => {
  const map = G.dataTexture(new Uint8Array(4), 1, 1)
  const { rt, refused, close } = await session({ map })
  try {
    // The atlas is asked for a slot once the turn catalogued the picture: what runs there moves it
    // after its layout was read.
    const textures = rt.vis.textures!
    const take = textures.take.bind(textures)
    let turns = 0,
      during: (() => void) | undefined
    textures.take = (...args) => {
      turns++
      during?.()
      during = undefined
      return take(...args)
    }
    map.image = twoByTwo()
    during = () => void (map.image = { data: new Uint8Array(64), width: 4, height: 4 })
    followPictureSize(rt, map, 'color')
    await turnsRun(rt)
    assert.deepEqual([turns, fits(rt, map)], [2, true], 'a new version: followed at the end')
    // Texels for 8 × 8 already: the picture grows in place.
    map.image = { data: new Uint8Array(256), width: 2, height: 2 }
    during = () => void Object.assign(map.image as object, { width: 8, height: 8 })
    followPictureSize(rt, map, 'color')
    await turnsRun(rt)
    assert.deepEqual([turns, fits(rt, map)], [3, false], 'grown in place, unmoved: no turn more')
    map.needsUpdate = true
    followPictureSize(rt, map, 'color')
    await turnsRun(rt)
    assert.deepEqual([turns, fits(rt, map)], [4, true], 'its record moved: it asks again')
    assert.deepEqual(refused, [])
  } finally {
    await close()
  }
})

// A texture let go of while a record pins its slot, its canvas resized: its turn is asked, and the
// page takes it again before that turn ran, the append queued right behind it. The turn ends short,
// its release still deferred; the append drops the deferral and tells its size (`retaken`) while the
// turn is not yet over, under the same version. Before, that notice was swallowed — ignored while
// its turn ran, the turn's end asking again only for a new version —: the texture kept its old slot,
// drawn cut or stretched for good for a canvas that stays.
test('a picture told its size while its turn runs — taken again under a pin before the turn — takes a slot of its new size at the end', async () => {
  const map = G.dataTexture(new Uint8Array(4), 1, 1)
  const { rt, refused, close } = await session({ map })
  try {
    const old = rt.vis.mapLayer.get(map)!
    // A record pins the old slot: its release is deferred, the link and slot kept, until the
    // session takes the texture again (`MaterialTable.defersRelease`, `dropsRelease`).
    const table = rt.vis.materialTable,
      letGo = new Set<number>()
    const real = {
      defers: table.defersRelease,
      deferred: table.releaseDeferred,
      drops: table.dropsRelease,
    }
    const pinned = (kind: string, slot: number) => kind === 'color' && slot === old
    table.defersRelease = (kind, slot, texture) =>
      pinned(kind, slot) ? (letGo.add(slot), true) : real.defers(kind, slot, texture)
    table.releaseDeferred = (kind, slot) =>
      pinned(kind, slot) ? letGo.has(slot) : real.deferred(kind, slot)
    table.dropsRelease = (kind, slot) =>
      pinned(kind, slot) ? letGo.delete(slot) : real.drops(kind, slot)
    releaseWebgpuTexture(rt, map, 'color')
    assert.equal(rt.vis.mapLayer.get(map), old, 'let go of under the pin: its link kept')
    map.image = twoByTwo()
    followPictureSize(rt, map, 'color')
    const taken = appendWebgpuTexture(rt, map, 'color')
    assert.equal(await taken, old, 'taken again: its slot handed back')
    await turnsRun(rt)
    assert.notEqual(rt.vis.mapLayer.get(map), old, 'another slot taken')
    assert.equal(fits(rt, map), true, 'of its new size')
    assert.deepEqual(refused, [])
  } finally {
    await close()
  }
})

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

test("a model's image copied in place moves the scene of a session holding it in that atlas, and no other's", async () => {
  const map = G.dataTexture(new Uint8Array(4), 1, 1),
    other = G.dataTexture(new Uint8Array(4), 1, 1)
  const { rt, close } = await session({ map })
  try {
    const { revisions } = rt.run.gate,
      before = revisions.scene
    followPictureMoved(rt, other, 'color')
    followPictureMoved(rt, map, 'data')
    assert.equal(revisions.scene, before, 'not held there: still')
    followPictureMoved(rt, map, 'color')
    assert.equal(revisions.scene, before + 1, 'held: moved in place, once')
  } finally {
    await close()
  }
})
