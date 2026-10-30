// The rasterization of volumes into the grids: the order the passes of the ortho grid are encoded in, on a recording device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { VG_PARAMS_STRIDE, type VoxelGridPasses } from './gridPasses.ts'
import type { GridSource } from './gridRasterize.ts'
import { encodeOrthoGrid, type OrthoGridSettings } from './orthoGridBuild.ts'
import type { GridView } from './gridPlan.ts'

// ---------- The order the passes are encoded in, on a recording device.

const calls: string[] = []
const fakePass = () => ({
  setPipeline: () => calls.push('pipeline'),
  setBindGroup: () => {},
  dispatchWorkgroups: (...n: number[]) => calls.push(`dispatch ${n}`),
  dispatchWorkgroupsIndirect: () => calls.push('dispatch indirect'),
  end: () => {},
})
const fakeEncoder = () =>
  ({
    beginComputePass: (d: { label: string }) => (
      calls.push(d.label.replace('Trillion3D heterogeneous volume grid ', '')),
      fakePass()
    ),
    clearBuffer: (b: { label: string }) => calls.push(`clear ${b.label}`),
  }) as unknown as GPUCommandEncoder
const fakeDevice = {
  queue: { writeBuffer: () => {} },
  createBindGroup: () => ({}),
} as unknown as GPUDevice
const stage = { layout: {}, pipeline: { get: () => ({}) } }
const passes = new Proxy({}, { get: () => stage }) as unknown as VoxelGridPasses

const SETTINGS: OrthoGridSettings = {
  maxTraceDistance: 30000,
  downsampleFactor: 1,
  minimumVoxelSizeInFrustum: 0.1,
  minimumVoxelSizeOutsideFrustum: 100,
  bottomLevelGridResolution: 4,
  indirectionGrid: true,
  indirectionGridResolution: 4,
  frustumGridShadingRate: 4,
  orthoGrid: true,
  orthoGridShadingRate: 4,
  frustumGridDepthSliceCount: 512,
  farPlaneAutoTransition: true,
  bottomLevelMemoryMegabytes: 1,
  homogeneousThreshold: 0.001,
  majorantGrid: true,
  majorantGridMax: false,
  topLevelBitmask: false,
}
const VIEW: GridView = {
  origin: [0, 0, -50],
  right: [1, 0, 0],
  up: [0, 1, 0],
  forward: [0, 0, 1],
  fovDegrees: 60,
  width: 640,
  height: 360,
  planes: Float64Array.from([
    1, 0, 0, 1e6, -1, 0, 0, 1e6, 0, 1, 0, 1e6, 0, -1, 0, 1e6, 0, 0, 1, 1e6, 0, 0, -1, 1e6,
  ]),
}

test('the ortho grid is built in order: cleared, sized, cut into tiles, each volume sampled between its positions and its folding, the majorants last', () => {
  calls.length = 0
  const made = new Map<string, number>()
  const source: GridSource = {
    volume: { origin: [0, 0, 0], extent: [5, 5, 5], radius: 9, minimumVoxelSize: 0.5 },
    boxMin: [-5, -5, -5],
    boxMax: [5, 5, 5],
    sample: () => calls.push('material'),
  }
  const grid = encodeOrthoGrid({
    device: fakeDevice,
    encoder: fakeEncoder(),
    passes,
    bufferOf: (key, size) => (made.set(key, size), { label: key, size } as unknown as GPUBuffer),
    noiseView: {} as GPUTextureView,
    maxBinding: 128 * 2 ** 20,
    mostGroups: 65535,
    view: VIEW,
    orthographic: false,
    planes: new Float32Array(20),
    sources: [source, source],
    options: { shadingRateInFrustum: 1, shadingRateOutOfFrustum: 2, useProjectedPixelSize: true },
    settings: SETTINGS,
    jitter: false,
    frame: 3,
  })
  assert.ok(grid)
  assert.equal(grid.indirection, true)
  assert.equal(grid.cellVoxels, 16)
  const order = calls.filter((call) => !call.startsWith('pipeline') && !call.startsWith('dispatch'))
  const at = (name: string) => order.indexOf(name)
  assert.ok(at('voxel size') < at('bottom level'))
  assert.ok(at('bottom level') < at('raster tiles'))
  // Two volumes: positions, material, folding, twice, in turn.
  assert.deepEqual(
    order.slice(order.indexOf('samples')),
    ['samples', 'material', 'rasterize', 'samples', 'material', 'rasterize'].concat(
      order.slice(order.indexOf('samples') + 6),
    ),
  )
  assert.equal(order.filter((c) => c === 'material').length, 2)
  assert.ok(calls.includes('dispatch indirect'))
  // The buffers: one volume's parameters a slot each.
  assert.equal(made.get('grid ortho raster parameters'), 2 * VG_PARAMS_STRIDE)
  assert.equal(made.get('grid ortho sizes'), 2 * VG_PARAMS_STRIDE)
  assert.ok(made.has('grid ortho majorant'))
})

test('no grid is built where there is no volume', () => {
  assert.equal(
    encodeOrthoGrid({
      device: fakeDevice,
      encoder: fakeEncoder(),
      passes,
      bufferOf: () => ({}) as GPUBuffer,
      noiseView: {} as GPUTextureView,
      maxBinding: 1 << 27,
      mostGroups: 65535,
      view: VIEW,
      orthographic: false,
      planes: new Float32Array(20),
      options: { shadingRateInFrustum: 1, shadingRateOutOfFrustum: 2, useProjectedPixelSize: true },
      jitter: false,
      frame: 0,
      sources: [],
      settings: SETTINGS,
    }),
    undefined,
  )
})
