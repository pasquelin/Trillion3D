// The sets of the strands an image asks at every image — the shadow on the surfaces, the deep shadows, the compute raster's
// tiles, the sky occlusion, the environment grid, the light, the voxels and the forward raster's resources —, found held, are
// answered by the set held, the parts of their key (or what they fit) compared in place, and their making is not asked: where
// each image made each ask's key, its options, the closures that make the set and the context of the call they read. Each set
// is made first by its own making, so that its key is the one the comparison reads. What an image asks them with is made by
// its own maker inside the measure — the compute raster's geometry (`hairRasterGeometry`), the forward raster's layout
// (`forwardLayout`) and the light's sizes (`lightingSizesOf`), each written into a record the image holds —, where each image
// made a literal of each, its pairs and its bounds spread into a call. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object made an image weighs
// sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { ensureHairBinned } from './binnedRasterPass.ts'
import { createHairDeepShadowState, ensureDeepShadow } from './deepShadowPass.ts'
import { environmentOf } from './environment.ts'
import { forwardSetOf } from './forward/forwardVisibility.ts'
import { blankForwardLayout, forwardLayout } from './forward/forwardMath.ts'
import { hairLightSide } from './hairLightPass.ts'
import type { HairVoxelSettings } from './inputs.ts'
import { ensureHairLightingSet, lightingSizesOf } from './lighting.ts'
import {
  blankRasterGeometry,
  HAIR_RASTER_DEFAULTS,
  hairRasterGeometry,
  hairRasterPlan,
} from './rasterModes.ts'
import { ensureSkyAo } from './skyAoPass.ts'
import { ensureSurfaceShadowSet } from './surfaceShadowPass.ts'
import type { HairViewGpu } from './viewGpu.ts'
import { createHairVoxelState, ensureVoxels, type HairVoxelFrame } from './voxelPass.ts'

// A device of a real one's limits: the light's sizes read its largest storage binding.
const limits = { maxBufferSize: 1 << 28, maxStorageBufferBindingSize: 1 << 27 }
const device = fakeDevice({ limits }).device as unknown as GPUDevice
const size = [256, 128] as const
const raster = { ...HAIR_RASTER_DEFAULTS, maxTiles: 1024 }
const fail = (error: unknown) => {
  throw error
}

/** `find` makes its set, then finds it held at every call: the same answer, nothing allocated. */
function foundHeld(name: string, find: () => unknown, ...hot: ((...args: never[]) => unknown)[]) {
  assert.ok(find(), `${name}: made`)
  const found = find()
  assert.ok(found, `${name}: found`)
  let other = 0
  const bytes = grown(() => {
    if (find() !== found) other++
  }, hot)
  assert.equal(other, 0, `${name}: the same answer at every call`)
  assert.ok(bytes < SAMPLES, `${name}: ${bytes} bytes over ${SAMPLES} calls`)
}

test('each set of the strands an image asks, found held, is answered allocating nothing', () => {
  const view = { inputs: { size } } as unknown as HairViewGpu
  foundHeld(
    'the shadow on the surfaces',
    () => ensureSurfaceShadowSet(view, device, size[0], size[1], 3),
    ensureSurfaceShadowSet,
  )
  const deep = createHairDeepShadowState()
  foundHeld('the deep shadows', () => ensureDeepShadow(device, deep, 64, fail), ensureDeepShadow)
  const plan = hairRasterPlan(raster)
  const geometry = blankRasterGeometry()
  foundHeld(
    'the compute raster’s tiles',
    () => {
      hairRasterGeometry(raster, plan, size, 1024, 1 << 27, geometry)
      const answer = ensureHairBinned(view.binned, device, geometry, plan)
      view.binned = answer.resources
      return answer
    },
    hairRasterGeometry,
    ensureHairBinned,
  )
  foundHeld('the sky occlusion', () => ensureSkyAo(view, device, size), ensureSkyAo)
  const side = hairLightSide(1024)
  foundHeld(
    'the environment grid',
    () => (view.environment = environmentOf(view, device, side)),
    environmentOf,
  )
  const rt = { lights: { store: { count: 5 } } } as unknown as WebgpuPagesRuntime
  const nodes = { capacity: 1024 }
  foundHeld(
    'the light',
    () => {
      const sizes = lightingSizesOf(rt, device, nodes, 3)!
      return ensureHairLightingSet(rt, device, view, sizes)
    },
    lightingSizesOf,
    ensureHairLightingSet,
  )
  const voxels = createHairVoxelState()
  const settings = {
    worldSize: 0.01,
    pageResolution: 8,
    pageCountPerDim: 2,
    maxPageIndexResolution: 8,
    aabbScale: 1,
    adaptive: false,
    gpuDriven: true,
  } as unknown as HairVoxelSettings
  const frame = { settings, macroGroups: [], fail } as unknown as HairVoxelFrame
  foundHeld('the voxels', () => ensureVoxels(device, voxels, frame), ensureVoxels)
  const held = blankForwardLayout()
  foundHeld(
    'the forward raster',
    () => {
      const layout = forwardLayout(size, raster, 1 << 27, held)!
      const answer = forwardSetOf(view, device, layout, 1024)
      view.forward = answer.resources
      return answer
    },
    forwardLayout,
    forwardSetOf,
  )
})
