// The textures a warming actor asks are the engine's one census of a surface's textures, each in the atlas the engine reads it through.
// Its geometry is asked again as each ask is spent, however many frames its warm-up lasts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { actorMaps, warmWorldActors } from './hlodWarm.ts'
import { viewAhead } from './hlodWarmView.fixture.ts'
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
  // HLOD cell 0's actor: its root page, in no bundle, then a page in each of two bundles.
  const dag = {
    pages: [{ material: 0 }, { material: 0 }, { material: 0 }],
    bundleOf: Int32Array.of(-1, 0, 1),
    hlod: { cells: Int32Array.of(0, 0, 0), parent: Int32Array.of(-1) },
  }
  // Its cell's content, 2 m to 3 m ahead of the eye.
  const content = Float64Array.of(-1, -1, -3, 1, 1, -2)
  const worldRoots = { dag, surfaces: [], table: { chain: { content } } }
  const asked: [number[], number][] = [],
    asks: { left: number }[] = []
  const prefetch = (pages: number[], updates: number) => {
    const ask = { left: Math.min(updates, 30) }
    asked.push([pages, updates])
    asks.push(ask)
    return ask
  }
  let warmth: ActorWarmth | undefined
  const { setup, selectionUniforms, gate } = viewAhead()
  const world = { warmWith: (given?: ActorWarmth) => void (warmth = given), pageBase: () => 100 }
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
