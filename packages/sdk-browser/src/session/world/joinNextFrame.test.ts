// A mesh added to a running world is in the image of the frame that follows its add, as a
// primitive a scene adds is in the GPU scene and drawn by the next frame (
// its root pages uploaded with its resource): whatever the world held — a mesh, or nothing —,
// whether it joins a batch the session holds, brings a new geometry or a dynamic one, alone or with
// others in one frame; and in every image after. Its resource — cut once, with its coarser levels
// where it has some (`cuts.ts`) — lands
// between two frames, it is seated there (`runtimeParts.ts`, `seatLanded`), its join loads its
// cover (`../../placement/append/webgpuAppend.ts`), its roots take the room the session's cut kept
// (`../../geometry/dag/pack/packCapacity.ts`, `openCapacity`; the cut an empty session keeps beside
// it, `GrowthInFlight.spare`) and join it in that frame's entry (`../../frame/render/render.ts`).
// Frames are led as a page leads them; the gap between two holds the work the frame before asked
// (`runtime.settled`), as a display frame's gap holds a small mesh's cut and join: the proof counts
// the frames between the add and the image, whatever the mock device's work takes. A mesh is in an
// image when that image drew clusters of its row, every page they come from resident
// (`World.inImage`): the camera sees every mesh. The engine's own session over the mock device
// (`engineWorld`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { FrameMetrics, FrameVerdict } from '../../../../sdk-core/src/contracts/metrics.ts'
import { engineWorld } from './engineWorld.fixture.ts'

/** A display frame's span. */
const FRAME_MS = 16
/** Frames each join is led over: its every image after the join is checked. */
const FRAMES = 10
/** The verdicts of a frame whose image the display shows (`FrameMetrics.frameVerdict`). */
const SHOWN: ReadonlySet<FrameVerdict> = new Set(['drawn', 'swapped', 'noiseFinal'])

type World = ReturnType<typeof engineWorld>

/** A world whose camera, 30 m back, sees every mesh the proof adds: from x = 0 to x = 22. */
function seeing(t: Parameters<typeof engineWorld>[0]) {
  const camera = new Camera('perspective')
  camera.position.set(11, 0, 30)
  return engineWorld(t, undefined, undefined, { camera })
}

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

/** Whether the image of the frame `metrics` describes is the one the display shows. */
const shown = (metrics: FrameMetrics | null) =>
  !!metrics && SHOWN.has(metrics.frameVerdict ?? 'drawn')

/** `world` opened on what its scene holds — nothing included —, its first image shown — its
 *  initial load over (`../../frame/loop/firstImage.ts`) — with every mesh of it drawn. */
async function running(world: World) {
  const meshes = world.scene.children as Mesh[]
  for (let frame = 0; frame < 60; frame++) {
    assert.ok(await world.runtime.drawable(), `a session runs: ${world.said.failed}`)
    const metrics = world.runtime.render() as FrameMetrics | null
    if (shown(metrics) && meshes.every(world.inImage)) return
    await pause(FRAME_MS)
  }
  assert.fail('what it opened on is shown')
}

/** A mesh at `x` of `shape`, its geometry declared dynamic when `dynamic`. */
function meshOf(shape: ReturnType<typeof geometry.box>, x: number, dynamic = false) {
  if (dynamic) shape.usage = 'dynamic'
  const mesh = object.mesh(shape, material.meshStandard())
  mesh.position.x = x
  return mesh
}

/** `meshes` added to `world` before frame 0 of `FRAMES` led frames: for each, whether the image the
 *  display shows at each frame holds it — the last image drawn, which drew clusters of its row, no
 *  page they come from missing (`World.inImage`). */
async function joined(world: World, meshes: Mesh[]) {
  const seen = meshes.map(() => [] as boolean[]),
    held = meshes.map(() => false)
  for (let frame = 0; frame < FRAMES; frame++) {
    if (frame === 0) for (const mesh of meshes) world.scene.add(mesh)
    const drawn = shown(world.runtime.render() as FrameMetrics | null)
    meshes.forEach((mesh, k) => {
      if (drawn) held[k] = world.inImage(mesh)
      seen[k].push(held[k])
    })
    await Promise.all([pause(FRAME_MS), world.runtime.settled()])
  }
  return seen
}

/** `seen` holds the mesh from frame 1 at the latest, and in every image after. */
function inNextImage(seen: boolean[], what: string) {
  const first = seen.indexOf(true)
  assert.ok(first >= 0 && first <= 1, `${what}: first in the image at frame ${first}`)
  const lost = seen.findIndex((held, frame) => frame > first && !held)
  assert.equal(lost, -1, `${what}: in the image at frame ${first}, lost at frame ${lost}`)
}

/** Eight meshes in one frame — a copy of what `world` holds, new static shapes, dynamic sheets —,
 *  then a static one alone, then a dynamic one alone: each in the image of the next frame. */
async function joinsNextFrame(world: World) {
  const burst = [
    meshOf(geometry.box(1, 1, 1), 2),
    meshOf(geometry.box(1, 2, 1), 4),
    meshOf(geometry.sphere(1, 16, 8), 6),
    meshOf(geometry.box(2, 1, 1), 8),
    ...[10, 12, 14].map((x) => meshOf(geometry.plane(4, 4, 30, 30), x, true)),
    meshOf(geometry.box(1, 1, 3), 16),
  ]
  const kinds = ['a copy', 'static', 'static', 'static', 'dynamic', 'dynamic', 'dynamic', 'static']
  ;(await joined(world, burst)).forEach((seen, k) => inNextImage(seen, `${kinds[k]} of a burst`))
  const [alone] = await joined(world, [meshOf(geometry.cylinder(1, 1, 2, 12), 18)])
  inNextImage(alone, 'a static mesh alone')
  const [sheet] = await joined(world, [meshOf(geometry.plane(4, 4, 20, 20), 20, true)])
  inNextImage(sheet, 'a dynamic mesh alone')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
}

test('a mesh added to a world holding one is in the image of the next frame: copied, static or dynamic, one or a burst', async (t) => {
  const world = seeing(t)
  world.scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  await running(world)
  await joinsNextFrame(world)
})

test('a mesh added to a world opened on nothing is in the image of the next frame: static or dynamic, one or a burst', async (t) => {
  const world = seeing(t)
  await running(world)
  await joinsNextFrame(world)
})
