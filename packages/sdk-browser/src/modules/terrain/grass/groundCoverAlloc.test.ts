// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { World } from '../../../session/world/world.ts'
import { followCover } from '../component.ts'
import { blendLayers } from '../layerBlend.ts'
import { terrainState } from '../state.ts'
import type { GrassBladesEntry } from './bladesStore.ts'
import { hillsTerrain } from './blades/groundClipmap.fixture.ts'
import { variety } from './blades/seed.fixture.ts'
import { holdGroundCover } from './groundCover.ts'

// A meadow of two varieties over a page's material whose video texture is told at every image: its
// values found as they were, the copy kept, nothing written, nothing made.
test('a ground cover whose varieties and density stay allocates nothing an image', () => {
  const g = material.graph('surface')
  const layers = [{ name: 'soil' }, { name: 'grass' }]
  g.output(
    'baseColor',
    blendLayers(g, layers, [g.constant(0.3, 0.2, 0.1), g.constant(0.1, 0.3, 0)]),
  )
  // A video's texture, told at each image: shared with the copy, it tells the copy itself.
  const video = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  const page = material.meshStandard({ graph: g, map: video })
  const state = terrainState(hillsTerrain(), {} as Object3D, page, () => undefined)
  const steps: (() => void)[] = []
  const world = {
    beforeFrame: (step: () => void) => (steps.push(step), () => {}),
    invalidate: () => {},
  } as unknown as World
  const entries = [variety(), variety({ density: 900 })].map(
    (v) => ({ layer: 1, variety: v }) as GrassBladesEntry,
  )
  holdGroundCover(world, state, undefined, entries)
  const step = steps[0]!
  step()
  followCover(state)
  const graph = state.worn.graph!,
    version = graph.version
  const worn = state.worn
  // What the texture's own tell costs, its listeners the cover's among them: the measure's floor.
  const told = grown(() => {
    video.needsUpdate = true
  }, [])
  const bytes = grown(() => {
    video.needsUpdate = true
    step()
    followCover(state)
  }, [step, followCover])
  assert.equal(state.worn, worn, 'the copy kept')
  assert.equal(graph.version, version, 'nothing written')
  assert.ok(bytes - told < SAMPLES, `${bytes - told} bytes over ${SAMPLES} frames past the tell's`)
})

// A page that animates a number of its graph at every image: the value written to the copy in
// place, its textures' list kept, nothing made past what the value's two writes make.
test('a page writing a number of its graph at every image costs its cover nothing', () => {
  const pageOf = () => {
    const g = material.graph('surface')
    const layers = [{ name: 'soil' }, { name: 'grass' }]
    g.output(
      'baseColor',
      blendLayers(g, layers, [g.constant(0.3, 0.2, 0.1), g.constant(0.1, 0.3, 0)]),
    )
    g.output('emissive', g.multiply(g.constant(1, 1, 1), g.scalarParameter('glow', 0.5)))
    const video = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
    return { g, page: material.meshStandard({ graph: g, map: video }) }
  }
  const bare = pageOf(),
    mirror = pageOf(),
    { g, page } = pageOf()
  const state = terrainState(hillsTerrain(), {} as Object3D, page, () => undefined)
  const steps: (() => void)[] = []
  const world = {
    beforeFrame: (step: () => void) => (steps.push(step), () => {}),
    invalidate: () => {},
  } as unknown as World
  holdGroundCover(world, state, undefined, [{ layer: 1, variety: variety() } as GrassBladesEntry])
  const step = steps[0]!
  step()
  followCover(state)
  const worn = state.worn
  let flip = false
  // What the value's two writes cost — the page's, heard by one listener as the cover hears it, and
  // its copy's, which the engine's write makes as any graph's —, on pages the cover does not
  // follow: the measure's floor.
  bare.page._listeners.subscribe(() => {})
  const written = grown(() => {
    flip = !flip
    bare.g.set('glow', flip ? 0.25 : 0.75)
    mirror.g.set('glow', flip ? 0.25 : 0.75)
  }, [])
  const bytes = grown(() => {
    flip = !flip
    g.set('glow', flip ? 0.25 : 0.75)
    step()
    followCover(state)
  }, [step, followCover])
  assert.equal(state.worn, worn, 'the copy kept')
  assert.equal(worn.graph!.values.get('glow'), g.values.get('glow'), 'the value written in place')
  assert.ok(
    bytes - written < SAMPLES,
    `${bytes - written} bytes over ${SAMPLES} frames past the writes'`,
  )
})
