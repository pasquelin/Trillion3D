// A canvas resized, a video that learned its size: its tiles were laid out at the old one, and the world said so and drew the old picture for
// good. It takes a new slot now, drawn at the size it has; the old one is given back once the surfaces read it.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { disposeQuadRun } from '../backend/testScenes.fixture.ts'
import { mappedQuadRun } from './mappedQuad.fixture.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import { texture } from '../../materials/live/index.ts'
import type { Engine } from '../../session/engine/types.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'

/** What the queue writes into a texture, by its first byte. */
function firstBytes(device: GPUDevice) {
  const firsts: number[] = []
  const { queue } = device
  const writeTexture = queue.writeTexture.bind(queue)
  queue.writeTexture = ((destination, data, layout, size) => {
    firsts.push((data as Uint8Array)[0])
    writeTexture(destination, data, layout, size)
  }) as GPUQueue['writeTexture']
  return firsts
}

const slotOf = (backend: unknown, map: Texture) => (backend as Engine).appendTexture(map, 'color')

test('a picture of another size takes a new slot, and gives the old one back', async () => {
  const map = G.dataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1)
  const { gpu, fixture, backend, cam, resize } = await mappedQuadRun(map)
  try {
    const writes = firstBytes(gpu.device)
    const old = await slotOf(backend, map)
    resize(2, 7)
    backend.render(cam)
    const slot = await slotOf(backend, map)
    assert.notEqual(slot, old, 'a new slot, one for two images of the size')
    assert.ok(writes.includes(7), 'the new picture is sent')
    backend.render(cam)
    const sent = writes.length
    backend.render(cam)
    assert.equal(await slotOf(backend, map), slot, 'a size taken asks nothing')
    assert.equal(writes.length, sent, 'and sends nothing')
    resize(1, 9)
    assert.equal(await slotOf(backend, map), old, 'the slot given back takes the next')
    resize(2, 3)
    resize(1, 4)
    assert.equal(
      await slotOf(backend, map),
      old,
      'back at its size before its turn: nothing to take',
    )
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('a size that moves again while the picture takes its slot is followed', async () => {
  const map = G.dataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1)
  let appended = 0
  const run = await mappedQuadRun(map, {
    onDiagnostic: ({ phase }) => {
      // The slot just taken, its turn not over: the next size is told to no one.
      if (phase !== 'material-texture-appended' || ++appended !== 1) return
      map.image = { data: new Uint8Array(64), width: 4, height: 4 }
      map.needsUpdate = true
      run.backend.render(run.cam)
    },
  })
  const { fixture, backend, resize } = run
  try {
    resize(2)
    const first = await slotOf(backend, map)
    await new Promise((settle) => setTimeout(settle))
    const last = await slotOf(backend, map)
    assert.equal(appended, 2, 'one slot for each size')
    assert.notEqual(last, first)
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('a size refused is said once, keeps the slot and the picture drawn, and another size asks again', async () => {
  const map = G.dataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1)
  const refused: string[] = []
  const { gpu, fixture, backend, cam, resize } = await mappedQuadRun(map, {
    onContentRefused: (what, reason) => refused.push(`${what}: ${reason}`),
  })
  const createTexture = gpu.device.createTexture.bind(gpu.device)
  gpu.device.createTexture = (descriptor) => {
    if ((descriptor.size as GPUExtent3DDict).width === 16) throw new Error('refused')
    return createTexture(descriptor)
  }
  try {
    const old = await slotOf(backend, map)
    resize(16)
    resize(16)
    assert.equal(await slotOf(backend, map), old, 'refused: its slot kept')
    map.needsUpdate = true
    backend.render(cam)
    assert.equal(await slotOf(backend, map), old)
    assert.equal(refused.length, 1, `said once for that size: ${refused}`)
    assert.match(refused[0], /^a picture: .*16x16/)
    resize(2)
    const taken = await slotOf(backend, map)
    assert.notEqual(taken, old, 'another size takes its slot')
    // A slot taken: the room the refusal stood in is gone, the size asks again.
    resize(16)
    assert.equal(await slotOf(backend, map), taken, 'refused again')
    assert.equal(refused.length, 2, 'and said again')
    map.needsUpdate = true
    backend.render(cam)
    assert.equal(await slotOf(backend, map), taken)
    assert.equal(refused.length, 2, 'the room the same, it does not ask')
    await (backend as Engine).appendTexture(G.dataTexture(new Uint8Array(4), 1, 1), 'color')
    gpu.device.createTexture = createTexture
    map.needsUpdate = true
    backend.render(cam)
    assert.notEqual(await slotOf(backend, map), taken, 'another slot taken: it asks, and takes')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('a picture past what the device holds is refused before its slot moves', async () => {
  const map = G.dataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1)
  const refused: string[] = []
  const { fixture, backend, resize } = await mappedQuadRun(
    map,
    { onContentRefused: (what, reason) => refused.push(`${what}: ${reason}`) },
    { maxTextureDimension2D: 1024 },
  )
  try {
    const old = await slotOf(backend, map)
    resize(1025)
    assert.equal(await slotOf(backend, map), old)
    assert.equal(refused.length, 1, JSON.stringify(refused))
    assert.match(refused[0], /past what the device holds/)
    resize(2)
    assert.notEqual(await slotOf(backend, map), old, 'within it, it takes its slot')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('a picture in both atlases takes a new slot in each', async () => {
  const map = G.dataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1)
  const { fixture, backend, resize } = await mappedQuadRun(map)
  const data = () => (backend as Engine).appendTexture(map, 'data')
  try {
    const [color, inData] = [await slotOf(backend, map), await data()]
    resize(2)
    assert.notEqual(await slotOf(backend, map), color)
    assert.notEqual(await data(), inData)
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

// A video between two sources, or told its size before it holds a frame, has nothing to fill a slot with: it gave up the one it drew.
test('a video with no frame keeps the slot it draws, until its frame', async () => {
  const video = {
    videoWidth: 1,
    videoHeight: 1,
    readyState: 2,
    paused: true,
    ended: false,
    addEventListener() {},
  }
  const map = texture.video(video as unknown as HTMLVideoElement)
  const { gpu, fixture, surface, backend, cam } = await mappedQuadRun(map)
  const moved = () => {
    map.needsUpdate = true
    surfaceWritten(surface)
    backend.render(cam)
  }
  const workingTextures = () => gpu.textures.filter((t) => t.label === 'Trillion3D texture scratch')
  try {
    const old = await slotOf(backend, map)
    // Seeking at its size, nothing is written over what is in place.
    const made = workingTextures().length
    video.readyState = 1
    moved()
    assert.equal(workingTextures().length, made, 'no working texture for a frame it does not hold')
    Object.assign(video, { videoWidth: 4, videoHeight: 4 })
    moved()
    assert.equal(await slotOf(backend, map), old, 'its size known, no frame')
    video.readyState = 2
    moved()
    assert.notEqual(await slotOf(backend, map), old, 'its frame')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})
