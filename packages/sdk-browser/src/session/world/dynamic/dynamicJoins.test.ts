// A geometry that is, or turns, dynamic draws once it joins a running world, whatever it joins at —
// before its first rewrite, between two rewrites, while its cut is in flight —, every frame from its
// first image on, its last rewrite in the float pool the passes read. Where its pages joined the
// session without their bytes, read before the host gave them (`Missing page`, refused for good):
// the editor's terrain chunks, which joined dynamic or turned it mid-stroke, were never drawn again
// (#1286). Frames are led as a page leads them, `FRAME_MS` apart, never waiting on the world; a mesh
// draws in a frame when the image the display shows then, the last one drawn, drew clusters of its
// row, every page they come from resident, judged as the frame that drew it ended (`World.inImage`,
// `display`): a frame that draws no image shows the one before it, which drew the mesh from the row
// it held then (#1598). The camera sees every mesh. The engine's own session over the mock device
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

type World = ReturnType<typeof seeing>
type Sheet = ReturnType<typeof geometry.plane>

/** A world whose camera, 20 m back, sees every sheet the proofs place: from x = -2 to x = 12;
 *  `ends` hears each frame's end, whether it drew an image, while frames are led (`display`). */
function seeing(t: Parameters<typeof engineWorld>[0]) {
  const camera = new Camera('perspective')
  camera.position.set(5, 0, 20)
  const ends: { hear?: (imaged: boolean) => void } = {}
  const world = engineWorld(t, undefined, undefined, {
    camera,
    ended: (imaged) => ends.hear?.(imaged),
  })
  return { ...world, ends }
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

/**
 * What the display shows of `meshes`, from `running`'s last frame on: whether the last image drawn
 * holds each — judged as the frame that drew it ended, against the rows that image drew
 * (`World.inImage`) —, and whether one was drawn since the last `took`. A frame whose cut did not
 * run — its tables made again for a list its content outgrew
 * (`../../../geometry/dag/queueGrowth.ts`, `tablesHeld`) —, a frame its hold kept, and a wait for
 * the image, which applies the change list (`runtime.drawable`), draw none: the display shows the
 * image before them (`../../../frame/render/gpuCut.ts`, `cutFrame`), which drew a mesh handed over
 * to its new row meanwhile from the row it left. Read against the new row, that image lacks it:
 * under load the joins of a stroke's resources land frames apart, and a hand-over can meet the cut
 * held for a list the join before it outgrew — a frame read as lost that showed the mesh (#1598).
 */
function display(world: World, meshes: Mesh[]) {
  // As `running` left the world: every mesh of its scene in the image shown, the others in none.
  const shown = meshes.map((mesh) => world.inImage(mesh))
  let imaged = false
  world.ends.hear = (image) => {
    if (!image) return
    imaged = true
    meshes.forEach((mesh, k) => (shown[k] = world.inImage(mesh)))
  }
  return {
    shown,
    /** Whether an image was drawn since the last call. */
    took() {
      const was = imaged
      imaged = false
      return was
    },
    end: () => void (world.ends.hear = undefined),
  }
}

/** `FRAMES` frames of `world`, `step` run ahead of each — a rewrite, a mesh added —, by the
 *  page's `render()` or the session's own loop (`loop`): whether each of `meshes` is in the image
 *  the display shows, frame by frame (`display`), and whether each frame drew one. */
async function led(world: World, meshes: Mesh[], step: (frame: number) => void, loop = false) {
  const { runtime } = world
  const shows = display(world, meshes)
  const drew = meshes.map(() => [] as boolean[]),
    imaged: boolean[] = []
  for (let frame = 0; frame < FRAMES; frame++) {
    step(frame)
    if (!loop) runtime.render()
    else {
      runtime.beforeFrame()
      runtime.afterDraw(runtime.explorer!.render() as FrameMetrics)
    }
    imaged.push(shows.took())
    shows.shown.forEach((held, k) => drew[k].push(held))
    await new Promise((settle) => setTimeout(settle, FRAME_MS))
  }
  shows.end()
  return { drew, imaged }
}

/** `drew` holds a first image, and no frame after it lost the mesh; `imaged`, the frames that drew
 *  an image, said with a loss. */
function drawnOnceJoined(drew: boolean[], what: string, imaged: boolean[]) {
  const first = drew.indexOf(true)
  assert.ok(first >= 0, `${what}: never drawn`)
  const lost = drew.findIndex((drawn, frame) => frame > first && !drawn)
  const images = imaged.flatMap((image, frame) => (image ? [frame] : [])).join(' ')
  assert.equal(
    lost,
    -1,
    `${what}: drawn at frame ${first}, lost at frame ${lost} (images drawn at frames ${images})`,
  )
}

/** A frame from `frame` on drew an image: the verdicts of the last frames are of an image drawn
 *  after the writes of `frame`, the strokes' last. */
const drawnSince = (imaged: boolean[], frame: number) =>
  assert.ok(imaged.indexOf(true, frame) >= 0, `no image drawn from frame ${frame} on`)

test('a geometry declared dynamic draws once it joins a running world, before its first rewrite or rewritten every frame from its join on', async (t) => {
  const world = seeing(t)
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  await running(world)
  const [still, stroked] = [sheet(true), sheet(true)]
  const meshes = [still, stroked].map((plane) => object.mesh(plane, material.meshStandard()))
  const { drew, imaged } = await led(world, meshes, (frame) => {
    if (frame === 0) for (const mesh of meshes) world.scene.add(mesh)
    if (frame >= 5 && frame < 20) rewrite(still, frame)
    if (frame < 20) rewrite(stroked, frame)
  })
  drawnOnceJoined(drew[0], 'joined before its first rewrite', imaged)
  drawnOnceJoined(drew[1], 'rewritten every frame from its join', imaged)
  drawnSince(imaged, 19)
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
  const { drew, imaged } = await led(world, [...drawnFirst, ...joining], (frame) => {
    if (frame >= 3 && frame < 25)
      [turned, shared, outgrown].forEach((plane) => rewrite(plane, frame))
    if (frame !== 12) return
    world.scene.add(joining[0])
    // A vertex leaves the box its pages are served in: a new resource, made as the mesh joins.
    outgrown.attributes.position.setZ(500, 40)
    world.scene.add(joining[1])
  })
  for (const k of [0, 1, 2]) {
    drawnOnceJoined(drew[k], `turned dynamic while drawn (${k})`, imaged)
    assert.equal(drew[k][0], true, 'drawn from before its stroke')
  }
  drawnOnceJoined(drew[3], 'joined mid-stroke', imaged)
  drawnOnceJoined(drew[4], 'joined as its geometry outgrows its box', imaged)
  drawnSince(imaged, 24)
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
  const { drew, imaged } = await led(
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
  drawnOnceJoined(drew[0], 'joined an empty world', imaged)
  assert.ok(pooled(world, plane), 'its rewrite')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})

test('a geometry its stroke turns dynamic, handed over to its new row while no image is drawn — by a wait for the image —, stays in the image the display shows, and draws from its new row in the next', async (t) => {
  const world = seeing(t)
  const plane = sheet(false)
  const mesh = object.mesh(plane, material.meshStandard())
  world.scene.add(mesh)
  await running(world)
  const shows = display(world, [mesh])
  // Rewritten on two frames in a row, a stroke: turned dynamic, its resource cut and joined off the
  // frame, after the second.
  for (const frame of [0, 1]) {
    rewrite(plane, frame)
    world.runtime.render()
  }
  shows.took()
  // The wait lands that cut and that join, then applies the change list — the hand-over among it —
  // and draws nothing (`../readiness.ts`, `drawableOf`): the hand-over lands where no image is
  // drawn, as one in the proofs above can land on a frame whose cut is held, wherever the load
  // puts it.
  assert.ok(await world.runtime.drawable(), `a session runs: ${world.said.failed}`)
  assert.equal(world.seatOf(mesh)?.batch.dynamic, true, 'handed over to its dynamic row')
  assert.equal(shows.took(), false, 'by a wait that drew no image')
  // The display shows the image before the wait, which drew it from the row it left; read against
  // its new row, in no image yet, that image lacks it.
  assert.deepEqual([shows.shown[0], world.inImage(mesh)], [true, false], 'shown from its old row')
  let imaged = false
  for (let frame = 0; frame < FRAMES && !imaged; frame++) {
    world.runtime.render()
    imaged = shows.took()
    if (!imaged) await new Promise((settle) => setTimeout(settle, FRAME_MS))
  }
  shows.end()
  assert.ok(imaged, 'an image drawn after the wait')
  const drawnFrom = [shows.shown[0], world.seatOf(mesh)?.batch.dynamic]
  assert.deepEqual(drawnFrom, [true, true], 'drawn from its new row in the next image')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})
