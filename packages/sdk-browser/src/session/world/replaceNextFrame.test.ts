// A drawn mesh its page replaces in one frame — removed, and its rebuilt copy added before the
// frame, as an editor rebuilds an object — is in every image, never beside its copy: the change
// list that took it away and brought the copy is applied together (`leaving.ts`), the mesh drawn
// until its copy draws, then let go in the write that draws the copy, as the GPU scene applies the
// removals and the adds of one change set before the frame that draws them (`FScene::Update`). The
// copy draws from the image of the next frame (`joinNextFrame.test.ts`). Frames are led as a page
// leads them, each read for the meshes it draws (`World.draws`): led faster than the copy's
// resource is cut and joins — a task between two, as a loaded page's frames come while that work
// runs —, then once it is done (`runtime.settled`). The engine's own session over the mock device
// (`engineWorld`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as task } from 'node:timers/promises'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { running, type World } from './restyle.fixture.ts'

/** Frames led while the copy's work runs: far past a cut and a join on the mock device. */
const FRAMES = 30

/** A frame led as a page leads it: drawn, the meshes in `scene` its image draws read — none when
 *  it drew no image, the display showing the one before. */
function drawnIn(world: World, scene: readonly Mesh[]) {
  const metrics = world.runtime.render() as FrameMetrics | null
  return metrics?.frameVerdict === 'drawn' ? scene.filter(world.draws) : undefined
}

/** `world` drawing a mesh of `shape`. */
async function drawing(world: World, shape: Geometry) {
  const mesh = object.mesh(shape, material.meshStandard())
  world.scene.add(mesh)
  await running(world, () => world.draws(mesh))
  return mesh
}

/** `mesh` replaced in `world` by a mesh of `shape`, in one frame. */
function replaced(world: World, mesh: Mesh, shape: Geometry) {
  const copy = object.mesh(shape, material.meshStandard())
  world.scene.remove(mesh)
  world.scene.add(copy)
  return copy
}

/** A frame led as a page leads it: the meshes its image draws, none when it drew no image, and
 *  whether it asked the session for the next (`invalidate`), which a world whose session leads its
 *  frames draws alone. */
type Led = { drawn?: readonly Mesh[]; asked: boolean }

/** `frames` frames led a task apart, each read for the meshes of `meshes` it draws. */
async function pageFrames(world: World, meshes: () => readonly Mesh[], frames = FRAMES) {
  const led: Led[] = []
  const explorer = world.runtime.explorer!,
    ask = explorer.invalidate
  let asks = 0
  explorer.invalidate = () => (asks++, ask())
  for (let frame = 0; frame < frames; frame++) {
    const before = asks
    led.push({ drawn: drawnIn(world, meshes()), asked: asks > before })
    await task()
  }
  explorer.invalidate = ask
  return led
}

/** The images `led` drew. */
const imagesOf = (led: readonly Led[]) => led.flatMap(({ drawn }) => (drawn ? [drawn] : []))

/** Every image draws one of `mesh` and `copy`, never both: `mesh`, then `copy` from an image on. */
function handedOn(images: readonly (readonly Mesh[])[], mesh: Mesh, copy: Mesh, what: string) {
  images.forEach((drawn, at) =>
    assert.equal(drawn.length, 1, `${what}: image ${at} draws one of them, not ${drawn.length}`),
  )
  const first = images.findIndex((drawn) => drawn[0] === copy)
  assert.ok(first > 0, `${what}: the copy drawn from image ${first}`)
  assert.ok(
    images.every((drawn, at) => drawn[0] === (at < first ? mesh : copy)),
    `${what}: the mesh until its copy draws, the copy after`,
  )
}

/** Shapes a mesh is replaced by: its own content again, other content, a dynamic sheet. */
const COPIES: [string, () => Geometry][] = [
  ['the same content', () => geometry.box(1, 1, 1)],
  ['other content', () => geometry.sphere(1, 16, 8)],
  ['a dynamic sheet', () => Object.assign(geometry.plane(4, 4, 20, 20), { usage: 'dynamic' })],
]

test('a mesh replaced by its copy in one frame is in every image a loaded page draws, its copy once it draws, never both', async (t) => {
  for (const [what, shape] of COPIES) {
    const world = engineWorld(t)
    const mesh = await drawing(world, geometry.box(1, 1, 1))
    const copy = replaced(world, mesh, shape())
    const led = await pageFrames(world, () => [mesh, copy])
    handedOn(imagesOf(led), mesh, copy, what)
    // Each frame led while the mesh waits on its copy — the first, the scene not read yet — asks
    // the next one.
    const first = led.findIndex(({ drawn }) => drawn?.[0] === copy)
    assert.ok(
      led.slice(1, first).every(({ asked }) => asked),
      `${what}: each asks the next`,
    )
    await world.runtime.settled()
    assert.deepEqual(drawnIn(world, [mesh, copy]), [copy], `${what}: the copy drawn once settled`)
    assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
  }
})

test('a mesh rebuilt every frame is in every image, the last copy drawn once the rebuilds stop; one undone is drawn throughout; one replaced by nothing to draw leaves', async (t) => {
  const world = engineWorld(t)
  const first = await drawing(world, geometry.box(1, 1, 1))
  let shown = first
  const meshes: Mesh[] = [first]
  for (let frame = 1; frame <= 8; frame++) {
    shown = replaced(world, shown, geometry.box(1, 1 + frame / 8, 1))
    meshes.push(shown)
    const drawn = drawnIn(world, meshes)
    if (drawn) assert.equal(drawn.length, 1, `frame ${frame} draws one of them`)
    await task()
  }
  const settled = imagesOf(await pageFrames(world, () => meshes))
  settled.forEach((drawn) => assert.equal(drawn.length, 1, 'one of them in each image'))
  assert.deepEqual(settled.at(-1), [shown], 'the last copy drawn')
  // Replaced, then undone before its copy drew: the mesh never leaves an image.
  const copy = replaced(world, shown, geometry.sphere(1, 12, 6))
  await task()
  world.scene.remove(copy)
  world.scene.add(shown)
  const undone = imagesOf(await pageFrames(world, () => [shown, copy]))
  assert.ok(
    undone.every((drawn) => drawn.length === 1 && drawn[0] === shown),
    'the mesh in every image',
  )
  // Replaced by a mesh with nothing to draw: let go once that one is read.
  const empty = replaced(world, shown, new Geometry())
  await world.runtime.settled()
  assert.deepEqual(drawnIn(world, [shown, empty]), [], 'nothing left to draw')
})
