// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { viewOf } from '../../materials/surface/surfaceOutputs.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import {
  skyOcclusionGate,
  skyOcclusionPlanned,
  sourcesOf,
  type SkyOcclusionSources,
} from './encodeSkyOcclusion.ts'

// The sky occlusion's gate is a record held and written in place, read by its caller at once, and
// the sources are written into the caller's own record: an image asks them allocating nothing,
// where each ask made the gate's record, its settings and the sources'. The normals are the
// surfaces' view of that name.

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
    gpu: { device: { label: 'device' }, surfaces: { views: () => surfaceViews } },
  } as unknown as WebgpuPagesRuntime
}

/** What the occlusion's caller hands to be written. */
const into = {} as SkyOcclusionSources

test("the gate is the record held, the sources written into the caller's, the normals the surfaces' own view", () => {
  const rt = runtime()
  const gate = skyOcclusionGate(rt, false)!
  assert.equal(skyOcclusionGate(rt, false), gate, 'one gate record')
  assert.equal(gate.scene, rt.distanceFields!.scene)
  assert.equal(gate.settings.allowed, true)
  assert.equal(sourcesOf(rt, true, into), rt.gpu.device, 'the device drawn on')
  assert.equal(into.surfaceNormals, normals, "the surfaces' normals")
  assert.equal(into.depth, depth)
  assert.equal(into.vectors, undefined, 'no vectors measured')
})

test('an image asks the sky occlusion its gate and its sources allocating nothing', () => {
  const rt = runtime()
  let refused = 0
  const image = () => {
    if (!skyOcclusionPlanned(rt) || !sourcesOf(rt, true, into)) refused++
  }
  image()
  const bytes = grown(image, [skyOcclusionPlanned, skyOcclusionGate, sourcesOf])
  assert.equal(refused, 0, 'planned at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
