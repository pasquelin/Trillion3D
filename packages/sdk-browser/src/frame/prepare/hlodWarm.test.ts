// The textures a warming actor asks are the engine's one census of a surface's textures, each in the atlas the engine reads it through.
// Its geometry is asked again as each ask is spent, however many frames its warm-up lasts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { actorMaps, createMaterialsOf, createPrefetchOf, warmWorldActors } from './hlodWarm.ts'
import { servedWorld } from '../../geometry/hlod/worldIndexed.fixture.ts'
import { prefetchLog, viewAhead } from './hlodWarmView.fixture.ts'
import { CELL_CLUSTER } from '../../../../sdk-core/src/manifest/worldRootsCell.ts'
import type { ActorWarmth } from '../../geometry/dag/worlds/worldWarm.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'

const tex = () => ({}) as Texture

test('a surface’s maps are asked through the atlas the engine reads each through: the sheen colour a colour, the normal map data', () => {
  const map = tex(),
    normalMap = tex(),
    sheenColorMap = tex(),
    clearcoatMap = tex()
  const surface = {
    lit: true,
    sheen: 1,
    sheenRoughness: 0.5,
    map,
    normalMap,
    sheenColorMap,
    clearcoatMap,
  } as unknown as PageSurface
  const kinds = new Map(actorMaps(surface).map(({ texture, kind }) => [texture, kind]))
  assert.equal(kinds.get(map), 'color')
  assert.equal(kinds.get(normalMap), 'data')
  assert.equal(kinds.get(sheenColorMap), 'color', 'the sheen colour is a colour')
  assert.equal(kinds.get(clearcoatMap), 'data')
})

test('a texture a graph reads is asked too, as the census lists it', () => {
  const graphed = tex()
  const surface = { graph: { readTextures: () => [graphed] } } as unknown as PageSurface
  assert.deepEqual(actorMaps(surface), [{ texture: graphed, kind: 'color' }])
})

// A warm-up of more frames than a prefetch lasts at most (30 updates, `pageRequests.ts`) asks its
// actor's geometry again once the residency spent the ask, for the frames its count has left —
// where it asked only as the count started and once at zero, the pages unasked in between.
test('a warming actor asks its geometry again once its ask is spent, for the frames its count has left', () => {
  // HLOD cell 0's actor: its root page, held by its cell, then a page in each of two bundles.
  const words = new Uint32Array(3 * CELL_CLUSTER.words)
  for (let rank = 0; rank < 3; rank++) words[CELL_CLUSTER.words * rank + CELL_CLUSTER.bundle] = rank
  const recordsOf = () => ({ roots: [0], clusters: { count: 3, words } })
  const dag = { chain: { parent: Int32Array.of(-1) }, recordsOf }
  // Its cell's content, 2 m to 3 m ahead of the eye.
  const content = Float64Array.of(-1, -1, -3, 1, 1, -2)
  const worldRoots = { dag, surfaces: [], table: { chain: { content } } }
  const { asked, asks, prefetch } = prefetchLog()
  let warmth: ActorWarmth | undefined
  const { setup, selectionUniforms, gate } = viewAhead()
  const world = { warmWith: (given?: ActorWarmth) => void (warmth = given), actorBase: () => 100 }
  const rt = {
    context: { hlodWarmupFrames: 40, worldRoots },
    views: { mainImages: 0 },
    setup,
    vis: {},
    services: { residency: { prefetch } },
    run: { frame: 0, selectionUniforms, gate, gpuSelection: { world } },
  }
  warmWorldActors(rt as never)
  /** Main image `main`: the switch asks after the actor, then its warm-up asks. */
  const image = (main: number) => {
    rt.views.mainImages = main
    warmth!.warming(0, 0, 0)
    warmWorldActors(rt as never)
  }
  image(0)
  assert.deepEqual(asked, [[[101, 102], 40]], 'its count as it starts')
  for (let main = 1; main < 30; main++) image(main)
  assert.equal(asked.length, 1, 'its ask running: none more')
  asks[0].left = 0
  image(30)
  assert.deepEqual(asked[1], [[101, 102], 10], 'spent: asked again for the 10 frames left')
})

test('the warm-up reads nothing of an actor whose records are out, and keeps nothing of one that left', async (t) => {
  const { roots, lower } = await servedWorld(t),
    materialsOf = createMaterialsOf(roots.dag!),
    ranksOf = createPrefetchOf(roots.dag!)
  assert.equal(materialsOf(lower.cell).size, 0)
  assert.equal(ranksOf(lower.cell).length, 0)
  await roots.hold(lower.cell)
  const worn = materialsOf(lower.cell)
  assert.ok(worn.size > 0)
  assert.equal(materialsOf(lower.cell), worn, 'read once while it is in')
  roots.release(lower.cell)
  await roots.hold(lower.cell)
  assert.notEqual(materialsOf(lower.cell), worn, 'gone with the head: nothing kept of it')
  roots.release(lower.cell)
  assert.equal(materialsOf(lower.cell).size, 0)
  assert.equal(ranksOf(lower.cell).length, 0)
})
