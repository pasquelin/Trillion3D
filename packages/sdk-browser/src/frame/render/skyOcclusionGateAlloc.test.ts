// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { viewOf } from '../../materials/surface/surfaceOutputs.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { skyOcclusionGate, skyOcclusionPlanned, sourcesOf } from './encodeSkyOcclusion.ts'

// The sky occlusion's gate and its sources are records held and written in place, read by their
// caller at once: an image asks them allocating nothing, where each ask made the gate's record, its
// settings and the sources'. The normals are the surfaces' view of that name.

const depth = {}
const normals = { label: 'normals' }
const surfaceViews = [{}, {}, {}, {}]
surfaceViews[viewOf('normalRough')] = normals

/** A runtime whose gate holds and whose frame has its depth pyramid and normals. */
function runtime() {
  const main = { overrides: { lighting: true, skyLighting: true } }
  return {
    bounce: { wanted: false },
    views: { active: main, main },
    run: { diagnostic: 'beauty', depthDrawn: true },
    context: {},
    lights: { store: { unlit: false } },
    distanceFields: {
      scene: { meshes: { count: 1, generation: 0 } },
      skyLight: { light: { mobility: 'movable', castShadows: true } },
      occlusion: { read: undefined },
    },
    vis: { gpuHiz: { depth: () => depth } },
    gpu: { device: {}, surfaces: { views: () => surfaceViews } },
  } as unknown as WebgpuPagesRuntime
}

test("the gate and the sources are the records held, the normals the surfaces' own view", () => {
  const rt = runtime()
  const gate = skyOcclusionGate(rt, false)!
  assert.equal(skyOcclusionGate(rt, false), gate, 'one gate record')
  assert.equal(gate.scene, rt.distanceFields!.scene)
  assert.equal(gate.settings.allowed, true)
  const sources = sourcesOf(rt)!
  assert.equal(sourcesOf(rt), sources, 'one sources record')
  assert.equal(sources.normals, normals, "the surfaces' normals")
  assert.equal(sources.depth, depth)
})

test('an image asks the sky occlusion its gate and its sources allocating nothing', () => {
  const rt = runtime()
  let refused = 0
  const image = () => {
    if (!skyOcclusionPlanned(rt) || !sourcesOf(rt)) refused++
  }
  image()
  const bytes = grown(image, [skyOcclusionPlanned, skyOcclusionGate, sourcesOf])
  assert.equal(refused, 0, 'planned at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
