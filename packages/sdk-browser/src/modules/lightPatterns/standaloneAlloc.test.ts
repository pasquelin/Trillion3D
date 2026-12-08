// The lamps apart from the light pattern atlas are found again at each image where a lamp moved the store (an animated lamp bumps
// its epoch at every image): found in place — the list, its records and the walk kept —, such an image makes nothing, measured as
// the optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { lightPatternIdOf } from '../../../../sdk-core/src/world/material/lightPatternMaterial.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { standaloneLightPatterns } from './frame.ts'
import { gcOf } from '../../../../math/src/collector.fixture.ts'

const material = { kind: 'lightPattern' } as unknown as Material
const id = lightPatternIdOf(material)

test('lamps apart found again at each image the store moved create nothing', async () => {
  // A turn of its own, the collector run in it, as a busy machine's may: the lamps find their
  // material while what wears it holds it, never for the test's own scope.
  await new Promise((resolve) => setImmediate(resolve))
  gcOf()()
  const ids = ['light0', 'light1', 'light2']
  // Each lamp holds the material it wears, as a light does (`lightPatternSettings.ts`): its record
  // names it by an id, held weakly (`lightPatternMaterialOf`).
  const lights = ids.map((name) => ({ id: name, lightPattern: id, wears: material }))
  const store = {
    count: ids.length,
    ids,
    epoch: 0,
    lightPatternCount: ids.length,
    light: (name: string) => lights[ids.indexOf(name)],
  }
  const rt = {
    context: { lightPatternBounce: true },
    views: { active: { overrides: { lightPatterns: true } } },
    lights: { store },
  } as unknown as Parameters<typeof standaloneLightPatterns>[0]
  const image = () => {
    store.epoch++
    standaloneLightPatterns(rt)
  }
  image()
  assert.equal(standaloneLightPatterns(rt).length, 3)
  const bytes = grown(image, [image, standaloneLightPatterns]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
})
