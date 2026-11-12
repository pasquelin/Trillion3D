// A geometry that is, or turns, dynamic draws once it joins a running world, whatever it joins at —
// before its first rewrite, between two rewrites, while its cut is in flight —, every frame from its
// first image on, its last rewrite in the float pool the passes read. Where its pages joined the
// session without their bytes, read before the host gave them (`Missing page`, refused for good):
// the editor's terrain chunks, which joined dynamic or turned it mid-stroke, were never drawn again
// (#1286). Frames are led as a page leads them, `FRAME_MS` apart, never waiting on the world; a mesh
// draws in a frame when its image drew clusters of its row, every page they come from resident
// (`World.inImage`), the camera seeing every mesh. The engine's own session over the mock device
// (`../engineWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { families } from '../../host/families.ts'
import { engineWorld } from '../engineWorld.fixture.ts'

/** A display frame's span: the cut, the join and the pages land between frames, as in a page. */
const FRAME_MS = 16
/** Frames each proof leads: past its strokes, room for the joins to land and the world to rest. */
const FRAMES = 40

type World = ReturnType<typeof engineWorld>
type Sheet = ReturnType<typeof geometry.plane>

/** A world whose camera, 20 m back, sees every sheet the proofs place: from x = -2 to x = 12. */
function seeing(t: Parameters<typeof engineWorld>[0]) {
  const camera = new Camera('perspective')
  camera.position.set(5, 0, 20)
  return engineWorld(t, undefined, undefined, { camera })
}

/** A sheet of 31 × 31 vertices, `declared` dynamic or left for its rewrites to turn. */
function sheet(declared: boolean) {
  const plane = geometry.plane(4, 4, 30, 30)
  if (declared) plane.usage = 'dynamic'
  return plane
}

/** A stroke's frame `frame` on `plane`: its first twenty vertices moved, the list written. */
function rewrite(plane: Sheet, frame: number) {
  const position = plane.attributes.position
  for (let v = 0; v < 20; v++) position.setZ(v, Math.sin(frame + v) * 0.1)
  position.needsUpdate = true
}

/** Whether the live float pool of `world`'s device holds `plane`'s positions, in order: what the
 *  passes read of a dynamic geometry (`geometry/pages/pool/geometryPool.ts`). */
function pooled({ gpu }: World, plane: Sheet) {
  const wanted = Float32Array.from(plane.attributes.position.array as ArrayLike<number>)
  const stores = gpu.buffers.filter((buffer) => buffer.label?.endsWith('concatPos'))
  const { data } = stores.at(-1) as unknown as { data: Uint8Array }
  const floats = new Float32Array(data.buffer, data.byteOffset, data.byteLength >> 2)
  for (let at = 0; at + wanted.length <= floats.length; at += 3)
    if (wanted.every((value, k) => floats[at + k] === value)) return true
  return false
}

/** `world` opened on what its scene holds, frames drawn until every mesh of it draws. */
async function running(world: World) {
  const { runtime, scene, inImage } = world
  const meshes = scene.children as Mesh[]
  for (let frame = 0; frame < FRAMES; frame++) {
    assert.ok(await runtime.drawable(), `a session runs: ${world.said.failed}`)
    runtime.render()
    if (meshes.every(inImage)) return
    await new Promise((settle) => setTimeout(settle, FRAME_MS))
  }
  assert.fail('what it opened on draws')
}

/** `FRAMES` frames of `world`, `step` run ahead of each — a rewrite, a mesh added —, by the
 *  page's `render()` or the session's own loop (`loop`): whether each of `meshes` drew, frame by
 *  frame. */
async function led(world: World, meshes: Mesh[], step: (frame: number) => void, loop = false) {
  const { runtime } = world
  const drew = meshes.map(() => [] as boolean[])
  for (let frame = 0; frame < FRAMES; frame++) {
    step(frame)
    if (!loop) runtime.render()
    else {
      runtime.beforeFrame()
      runtime.afterDraw(runtime.explorer!.render() as FrameMetrics)
    }
    meshes.forEach((mesh, k) => drew[k].push(world.inImage(mesh)))
    await new Promise((settle) => setTimeout(settle, FRAME_MS))
  }
  return drew
}

/** `drew` holds a first image, and no frame after it lost the mesh. */
function drawnOnceJoined(drew: boolean[], what: string) {
  const first = drew.indexOf(true)
  assert.ok(first >= 0, `${what}: never drawn`)
  const lost = drew.findIndex((drawn, frame) => frame > first && !drawn)
  assert.equal(lost, -1, `${what}: drawn at frame ${first}, lost at frame ${lost}`)
}

test('a geometry declared dynamic draws once it joins a running world, before its first rewrite or rewritten every frame from its join on', async (t) => {
  const world = seeing(t)
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  await running(world)
  const [still, stroked] = [sheet(true), sheet(true)]
  const meshes = [still, stroked].map((plane) => object.mesh(plane, material.meshStandard()))
  const drew = await led(world, meshes, (frame) => {
    if (frame === 0) for (const mesh of meshes) world.scene.add(mesh)
    if (frame >= 5 && frame < 20) rewrite(still, frame)
    if (frame < 20) rewrite(stroked, frame)
  })
  drawnOnceJoined(drew[0], 'joined before its first rewrite')
  drawnOnceJoined(drew[1], 'rewritten every frame from its join')
  for (const plane of [still, stroked]) assert.ok(pooled(world, plane), 'its last rewrite')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})

test('a geometry its rewrites turn dynamic draws throughout: drawn before its stroke, joined mid-stroke, or joined as it outgrows its box', async (t) => {
  const world = seeing(t)
  const [turned, shared, outgrown] = [sheet(false), sheet(false), sheet(false)]
  const drawnFirst = [turned, shared, outgrown].map((plane) =>
    object.mesh(plane, material.meshStandard()),
  )
  for (const mesh of drawnFirst) world.scene.add(mesh)
  await running(world)
  // A second mesh of each of the last two: placed apart, it joins once its geometry is dynamic.
  const joining = [shared, outgrown].map((plane) => object.mesh(plane, material.meshStandard()))
  joining.forEach((mesh) => (mesh.position.x = 10))
  const drew = await led(world, [...drawnFirst, ...joining], (frame) => {
    if (frame >= 3 && frame < 25)
      [turned, shared, outgrown].forEach((plane) => rewrite(plane, frame))
    if (frame !== 12) return
    world.scene.add(joining[0])
    // A vertex leaves the box its pages are served in: a new resource, made as the mesh joins.
    outgrown.attributes.position.setZ(500, 40)
    world.scene.add(joining[1])
  })
  for (const k of [0, 1, 2]) {
    drawnOnceJoined(drew[k], 'turned dynamic while drawn')
    assert.equal(drew[k][0], true, 'drawn from before its stroke')
  }
  drawnOnceJoined(drew[3], 'joined mid-stroke')
  drawnOnceJoined(drew[4], 'joined as its geometry outgrows its box')
  for (const plane of [turned, shared, outgrown])
    assert.ok(pooled(world, plane), 'its last rewrite')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})

test("a geometry declared dynamic joins a world opened on nothing, rewritten once while its cut is in flight, on the session's own loop", async (t) => {
  const world = seeing(t)
  await running(world)
  const plane = sheet(true)
  const mesh = object.mesh(plane, material.meshStandard())
  // Its only rewrite lands once the cut its join asked has read its lists, before that cut lands:
  // the editor's single edit of a chunk that just joined.
  const work = families.pageWork,
    load = work.load
  let armed = false
  t.mock.method(work, 'load', () => {
    if (armed) queueMicrotask(() => rewrite(plane, 7))
    armed = false
    return load.call(work)
  })
  const [drew] = await led(
    world,
    [mesh],
    (frame) => {
      if (frame !== 0) return
      armed = true
      world.scene.add(mesh)
    },
    true,
  )
  assert.equal(armed, false, 'rewritten as its cut ran')
  drawnOnceJoined(drew, 'joined an empty world')
  assert.ok(pooled(world, plane), 'its rewrite')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})
