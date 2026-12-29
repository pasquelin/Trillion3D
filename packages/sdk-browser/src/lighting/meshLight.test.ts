// The meshes' fields and imprints set while the session draws (`meshLight.ts`): the scene then
// places what a session opened with them places, the placements that keep theirs left as they
// stand, and an image after asks nothing more (#1807).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { PageRec } from '../geometry/selection/types.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import { rig } from './distanceField/frameRig.fixture.ts'
import { landed } from './meshLight.fixture.ts'
import { landMeshLight } from './meshLight.ts'
import type { MeshLight } from './meshFiles.ts'

/** The rig's world of `count` placements, every other one of mesh 1, one page each mesh. */
function world(count: number, fields: 'one' | 'both') {
  const world = rig(count),
    { rt, roots } = world
  const [first] = rt.context.distanceFields!,
    second: MeshField = { ...first, mesh: 1 }
  const pages = [0, 1].map(() => [{ drawSource: { casting: 0 } } as unknown as PageRec])
  pages[0][0].distanceField = true
  roots.forEach((root, k) => Object.assign(root, { mesh: k % 2, pages: pages[k % 2] }))
  const rewritten: number[] = []
  Object.assign(rt.layout, {
    placement: { baseOfRoot: roots.map((_, k) => k) },
    clusters: { rewritePage: (page: number) => void rewritten.push(page) },
  })
  if (fields === 'both') rt.context.distanceFields = [first, second]
  const placed = () =>
    rt.distanceFields!.scene.meshes.placements.map((at) => [at.root, at.field.mesh] as const)
  // The first image waits for the passes' programs, and places nothing.
  const settled = async () => (await world.image(), await world.image())
  return { ...world, settled, both: [first, second], pages, rewritten, placed }
}
const named = (placed: ReturnType<ReturnType<typeof world>['placed']>, roots: readonly unknown[]) =>
  placed.map(([root, mesh]) => [roots.indexOf(root), mesh]).sort(([a], [b]) => a - b)

test('fields that land while the session draws place what a session opened with them places', async () => {
  const opened = world(6, 'both'),
    joined = world(6, 'one')
  await opened.settled()
  await joined.settled()
  assert.equal(joined.placed().length, 3, 'the meshes joined have no field yet')
  landed(joined.rt, { fields: joined.both, imprints: [] })
  await joined.image()
  const placed = named(joined.placed(), joined.roots)
  assert.deepEqual(
    placed.map(([rank]) => rank),
    [0, 1, 2, 3, 4, 5],
  )
  assert.deepEqual(placed, named(opened.placed(), opened.roots))
  assert.deepEqual(joined.told.slice(-1), [CAUSE.distanceFieldBuilt], 'a held view draws them')
})

test('the clusters of the meshes that gained a field alone are written again, once', async () => {
  const { rt, image, both, pages, rewritten } = world(6, 'one')
  await image()
  landed(rt, { fields: both, imprints: [] })
  assert.deepEqual([pages[1][0].distanceField, rewritten], [true, [1]])
  landed(rt, { fields: both, imprints: [] })
  assert.deepEqual(rewritten, [1])
})

test('fields let go take their placements and their atlas room with them, 200 times over', async () => {
  const { rt, image, settled, both, placed, pages } = world(6, 'one')
  await settled()
  const { meshes } = rt.distanceFields!.scene
  const held = () => [
    placed().length,
    meshes.atlas.assets.filter(Boolean).length,
    meshes.atlas.blocks.used,
  ]
  const before = held()
  for (let k = 0; k < 200; k++) {
    landed(rt, { fields: both, imprints: [] })
    await image()
    assert.equal(placed().length, 6)
    landed(rt, { fields: [both[0]], imprints: [] })
    await image()
  }
  assert.deepEqual(held(), before)
  assert.equal(pages[1][0].distanceField, false)
})

test('an image after the one that placed them reads no root again', async () => {
  const { rt, image, both, asked } = world(6, 'one')
  await image()
  await image()
  asked.now = 0
  await image()
  const still = asked.now
  landed(rt, { fields: both, imprints: [] })
  await image()
  asked.now = 0
  await image()
  assert.equal(asked.now, still)
})

test('files that land while a capture draws its images light the first image after it', async () => {
  const { rt, image, both, placed, settled } = world(6, 'one')
  await settled()
  Object.assign(rt, { capture: { capturing: true } })
  let stale: MeshLight | undefined = { fields: both, imprints: [] }
  const take = () => [stale, (stale = undefined)][0]
  Object.assign(rt, { signal: new AbortController().signal })
  Object.assign(rt.context, { meshFiles: { take } })
  for (let k = 0; k < 3; k++) {
    landMeshLight(rt)
    await image()
    assert.equal(placed().length, 3, 'every image of the capture is lit alike')
  }
  rt.capture.capturing = false
  landMeshLight(rt)
  await image()
  assert.equal(placed().length, 6)
})

test('the fields begun again take the places a session that opened with them gives, whatever order they landed in (#1573)', async () => {
  const opened = world(6, 'both'),
    joined = world(6, 'one')
  await opened.settled()
  await joined.settled()
  landed(joined.rt, { fields: joined.both, imprints: [] })
  await joined.image()
  const layout = ({ rt, roots }: ReturnType<typeof world>) => {
    const { atlas, placements } = rt.distanceFields!.scene.meshes
    return {
      placed: placements.map(({ root }) => (roots as readonly unknown[]).indexOf(root)),
      assets: atlas.assets.map((asset) => [asset?.field.mesh, asset?.mips]),
    }
  }
  assert.notDeepEqual(layout(joined), layout(opened), 'the landing decides the places')
  const { meshes } = joined.rt.distanceFields!.scene,
    { generation } = meshes
  for (const each of [opened, joined]) {
    each.rt.distanceFields!.scene.restart()
    await each.image()
  }
  assert.deepEqual(layout(joined), layout(opened))
  assert.equal(meshes.generation, generation + 1, 'what binds them binds them again')
})

test('fields read by parts are not begun again: a capture asks the network for no mip the play had read (#1573)', async () => {
  const { rt, settled, image } = world(6, 'both')
  await settled()
  const { meshes } = rt.distanceFields!.scene,
    { atlas } = meshes
  const [mip] = atlas.assets[0]!.field.mips
  let asked = 0
  Object.assign(mip!, { read: () => (asked++, new Promise(() => {})) })
  rt.distanceFields!.scene.restart()
  await image()
  assert.deepEqual([meshes.atlas === atlas, asked], [true, 0])
})
