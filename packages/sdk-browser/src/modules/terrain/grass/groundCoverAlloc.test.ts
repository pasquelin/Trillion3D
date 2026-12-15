// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { World } from '../../../session/world/world.ts'
import { followCover } from '../component.ts'
import { blendLayers } from '../layerBlend.ts'
import { terrainState } from '../state.ts'
import type { GrassBladesEntry } from './bladesStore.ts'
import { hillsTerrain } from './blades/groundClipmap.fixture.ts'
import { variety } from './blades/seed.fixture.ts'
import { holdGroundCover } from './groundCover.ts'

// A meadow of two varieties over a still page's material, at every image: its values found as they
// were, nothing written, nothing made.
test('a ground cover whose varieties and density stay allocates nothing an image', () => {
  const g = material.graph('surface')
  const layers = [{ name: 'soil' }, { name: 'grass' }]
  g.output(
    'baseColor',
    blendLayers(g, layers, [g.constant(0.3, 0.2, 0.1), g.constant(0.1, 0.3, 0)]),
  )
  const page = material.meshStandard({ graph: g })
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
  const bytes = grown(() => {
    step()
    followCover(state)
  }, [step, followCover])
  assert.equal(graph.version, version, 'nothing written')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
