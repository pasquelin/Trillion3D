// A compiled model's texture whose picture went live (`LoadedModel.setImage`), followed by a running
// session: its slot laid out from the cooked chain takes one laid out from the picture, the old one
// drawn until then and given back; the picture given again at its size is copied in place; given
// back, it reads its chain from a new slot again, its live slot and working texture let go. Each
// new slot, and each copy in place, moves the scene in place, as a material written: a path traced
// image starts over, whoever wrote the picture. A model's image given a page's canvas through
// `setImage` takes the same path, its canvas copied by the device's image copy. A picture given
// while a session opens — after its catalogue, before its pages hold a slot — is drawn by its next
// follow; one given as its device is lost, by the session opened again from its first image.
import '../../wasm/sdkWasm.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { previewLevels } from '../../../../../tests/fixtures/manifest/manifestBinaryLevels.ts'
import { quadScene } from '../backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from '../backend/runtime.ts'
import { prepareWebgpuBackend } from '../prepare/prepare.ts'
import { disposeWebgpuPages } from './metrics.ts'
import { MANIFEST_IDENTITY } from '../../session/engine/pagesEngine.fixture.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { liveImages, writtenImages } from '../../materials/texture/liveImages.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { TexturePreview } from '../../../../sdk-core/src/texture/previewContracts.ts'
import { loadedModel } from '../../session/world/models/models.fixture.ts'

/** The chain the cook baked for the quad's map: 4 × 4, whole in the sidecar. */
const chain: TexturePreview = {
  ...{ texture: 0, image: 0, width: 4, height: 4, sourceKind: 0, sourceBufferView: -1 },
  ...{ sha256: 'd'.repeat(64), atlas: 0, firstLevel: 0, bakedLevels: 0 },
  ...previewLevels(4, 4, 9),
}

/** A session of the quad wearing `map`, whose cache holds `chain` for it, the pictures its device
 *  copied (`copyExternalImageToTexture`) and its loss; `during` runs once as it opens, after its
 *  catalogue and before its pages hold a slot: as the textures wait on the previews' tails. */
async function session(map: Texture, during?: () => void) {
  installGpuGlobals()
  const { device, imageCopies, lose } = fakeDevice(BACKEND)
  const scene = quadScene()
  Object.assign(scene.material as PageSurface, { map })
  const textureCaches = createTextureCaches(createPageCache())
  const { ensureLevels } = textureCaches
  textureCaches.ensureLevels = (...args) => {
    const once = during
    during = undefined
    once?.()
    return ensureLevels(...args)
  }
  const metadata = { key: 'k', texturePreviews: [chain] }
  textureCaches.add([{ ranks: new Map([[map, 0]]), metadata, base: 'file:///cache/' }])
  const refused: string[] = []
  const rt = createWebgpuPagesRuntime({
    textureCaches,
    ...scene,
    metadata: { ...scene.metadata, ...MANIFEST_IDENTITY },
    gpuDevice: device,
    maxResidentPages: 2,
    viewport: [32, 32],
    onContentRefused: (what, reason) => refused.push(`${what}: ${reason}`),
  })
  await prepareWebgpuBackend(rt, device)
  const close = async () => {
    await disposeWebgpuPages(rt)
    scene.geometry.dispose()
    scene.material.dispose()
  }
  return { rt, refused, close, imageCopies, lose }
}

/** The frame's follow of the texture records, and every slot it asked taken or refused. */
async function follow(rt: WebgpuPagesRuntime) {
  rt.vis.textures!.followSampling()
  for (let turn = 0; turn < 4; turn++) {
    await rt.layout.growing?.catch(() => {})
    await new Promise((settle) => setImmediate(settle))
  }
}

/** The quad's map as the session holds it: its slot, the source of its tiles, and the scene's
 *  revision. */
const held = (rt: WebgpuPagesRuntime, map: Texture) => {
  const slot = rt.vis.mapLayer.get(map)!
  return {
    slot,
    source: rt.vis.textures!.color.textures[slot].source,
    scene: rt.run.gate.revisions.scene,
  }
}

/** `map` shown live as a model's image is (`setModelImage`). */
const showLive = (map: Texture) => (liveImages.add(map), writtenImages.add(map))

const square = (side: number) => ({
  data: new Uint8Array(side * side * 4),
  width: side,
  height: side,
})

test('a cooked map gone live takes a slot of its picture, is copied in place, and reads its chain again given back', async () => {
  const map = G.dataTexture(new Uint8Array(4), 1, 1)
  const standIn = map.image
  const { rt, refused, close } = await session(map)
  try {
    const cooked = held(rt, map)
    assert.equal(cooked.source.kind, 'bytes', 'opened on its chain')
    showLive(map)
    map.image = square(8)
    await follow(rt)
    const live = held(rt, map)
    assert.notEqual(live.slot, cooked.slot, 'a slot of its own')
    assert.deepEqual(live.source, { kind: 'host', map, cooked: true })
    assert.ok(live.scene > cooked.scene, 'the scene moved in place')
    assert.equal(
      rt.vis.textures!.color.textures[cooked.slot].texture,
      undefined,
      'the chain let go',
    )
    const { tally, sources } = rt.vis.textures!.residency
    const { served, refreshed } = tally
    map.image = square(8)
    await follow(rt)
    const copied = held(rt, map)
    assert.equal(copied.slot, live.slot, 'the same size: copied in place')
    assert.ok(tally.refreshed > refreshed, 'its places refreshed: the imprints follow them')
    assert.equal(tally.served, served, 'no tile served')
    assert.ok(
      copied.scene > live.scene,
      'the scene moved in place: a path traced image starts over',
    )
    assert.ok(sources.liveBytes > 0, 'its working texture kept, live')
    liveImages.delete(map)
    map.image = standIn
    await follow(rt)
    const back = held(rt, map)
    assert.notEqual(back.slot, live.slot)
    assert.equal(back.source.kind, 'bytes', 'its chain again')
    assert.ok(back.scene > copied.scene, 'the scene moved in place again')
    assert.equal(sources.liveBytes, 0, 'the live slot and its working texture let go')
    assert.deepEqual(refused, [])
  } finally {
    await close()
  }
})

test('a live picture past what the atlas holds keeps the chain drawn, said by name', async () => {
  const map = G.dataTexture(new Uint8Array(4), 1, 1)
  const { rt, refused, close } = await session(map)
  try {
    const cooked = held(rt, map)
    showLive(map)
    map.image = { data: new Uint8Array(4), width: 1 << 16, height: 1 }
    await follow(rt)
    assert.equal(held(rt, map).slot, cooked.slot, 'the chain stays drawn')
    assert.equal(refused.length, 1)
    assert.match(refused[0], /^a picture: it stays drawn as it was, 65536x1 refused/)
  } finally {
    liveImages.delete(map)
    await close()
  }
})

test('a session closed while a picture is live lets its working texture go', async () => {
  const map = G.dataTexture(new Uint8Array(4), 1, 1)
  const { rt, close } = await session(map)
  const { sources } = rt.vis.textures!.residency
  try {
    showLive(map)
    map.image = square(8)
    await follow(rt)
    map.image = square(8)
    await follow(rt)
    assert.ok(sources.liveBytes > 0, 'copied in place: its working texture kept, live')
  } finally {
    await close()
    liveImages.delete(map)
  }
  assert.equal(sources.liveBytes, 0, 'the world disposed: let go with its pages')
})

test("a model's image given a canvas through setImage takes a slot of it, the canvas copied by the device", async () => {
  const map = G.dataTexture(new Uint8Array(4), 1, 1)
  const { rt, refused, close, imageCopies } = await session(map)
  // The model whose scene built the quad's map over its image 0, as a compile's load files it.
  const { loaded: model } = loadedModel([], {
    textureCaches: [{ ranks: new Map([[map, 0]]), shown: new Map([[map, 0]]) }],
    texturePreviews: [chain],
  })
  let asked = 0
  model._link = { image: () => void asked++ } as never
  try {
    const cooked = held(rt, map),
      copies = imageCopies.length
    await model.setImage(0, { width: 8, height: 8 } as unknown as OffscreenCanvas)
    assert.equal(asked, 1, 'its world asked a frame')
    await follow(rt)
    const live = held(rt, map)
    assert.notEqual(live.slot, cooked.slot, 'a slot of its own')
    assert.deepEqual(live.source, { kind: 'host', map, cooked: true })
    assert.ok(imageCopies.length > copies, "the canvas copied by the device's image copy")
    assert.ok(live.scene > cooked.scene, 'the scene moved in place')
    assert.deepEqual(refused, [])
  } finally {
    model.destroy()
    await close()
  }
})

test('a picture given live while a session opens, after its catalogue, is drawn by its next follow, nothing refused', async () => {
  const map = G.dataTexture(new Uint8Array(4), 1, 1)
  const { rt, refused, close } = await session(map, () => {
    showLive(map)
    map.image = square(8)
  })
  try {
    await follow(rt)
    assert.deepEqual(held(rt, map).source, { kind: 'host', map, cooked: true }, 'its picture')
    assert.deepEqual(refused, [])
  } finally {
    liveImages.delete(map)
    await close()
  }
})

test("a picture given live as its session's device is lost is drawn by the session opened again from its first image", async () => {
  const map = G.dataTexture(new Uint8Array(4), 1, 1)
  const lost = await session(map)
  assert.equal(held(lost.rt, map).source.kind, 'bytes', 'opened on its chain')
  showLive(map)
  map.image = square(8)
  lost.lose({ reason: 'unknown', message: 'device-lost' })
  await new Promise((settle) => setImmediate(settle))
  await lost.close()
  const again = await session(map)
  try {
    assert.deepEqual(held(again.rt, map).source, { kind: 'host', map, cooked: true })
    assert.deepEqual([...lost.refused, ...again.refused], [])
  } finally {
    liveImages.delete(map)
    await again.close()
  }
})
