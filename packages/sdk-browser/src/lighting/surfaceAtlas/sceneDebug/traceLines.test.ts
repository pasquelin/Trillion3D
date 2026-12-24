import assert from 'node:assert/strict'
import test from 'node:test'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { ViewProbeResources } from '../../../modules/bounce/engine.ts'
import type { ViewProbeGeometry } from '../../bounce/screen/viewProbeLayout.ts'
import { createGpuLines } from './gpuLines.ts'
import {
  createProbeTraces,
  probeTraceLinesWgsl,
  probeTraceSetupWgsl,
  type ProbeTraceOptions,
} from './traceLines.ts'

test('the setup kernel writes, for each ray of the nearest probe, its point, its length and its radiance, a self-hit short and red', () => {
  assert.match(probeTraceSetupWgsl, /fn debugProbeTraces\(/)
  assert.match(
    probeTraceSetupWgsl,
    /if\(away<best\)\{best=away;chosen=query\.counts\.x\+adaptive;\}/,
  )
  assert.match(
    probeTraceSetupWgsl,
    /if\(hit!=0u&&reached<0\.01\)\{reached=0\.05;light=vec3f\(1\.0,0\.0,0\.0\);\}/,
  )
  assert.match(probeTraceSetupWgsl, /traces\[slot\+1u\]=vec4f\(direction\*reached,0\.0\)/)
})

test('the lines kernel draws a segment from the point to the end of the ray, in the light through the composition table, against the depth where asked', () => {
  assert.match(probeTraceLinesWgsl, /visualizeTonemap\(light,draw\.tonemap!=0u\)/)
  assert.match(
    probeTraceLinesWgsl,
    /gpuLineWorldDepthTested\(origin,origin\+traces\[slot\+1u\]\.xyz,color\)/,
  )
  assert.match(probeTraceLinesWgsl, /gpuLineWorld\(origin,origin\+traces\[slot\+1u\]\.xyz,color\)/)
})

test("the setup kernel reads each tile's kept ranks where the placement writes them, the second half of its mask, and keeps that binding from image to image", async () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const buffer = (size: number) => gpu.device.createBuffer({ size, usage: GPUBufferUsage.STORAGE })
  const view = () =>
    gpu.device
      .createTexture({
        size: [4, 4],
        format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING,
      })
      .createView()
  const info = view()
  const mask = buffer(512)
  const resources = {
    info: [info, info],
    ray: view(),
    hit: view(),
    radiance: view(),
    pixels: buffer(256),
    indices: buffer(256),
    mask,
  } as unknown as ViewProbeResources
  const geometry = {
    width: 64,
    height: 32,
    tilesX: 8,
    tilesY: 4,
    tile: 8,
    tracing: 8,
    uniform: 32,
    maxAdaptive: 8,
    samplesX: 2,
    samplesY: 2,
  } as ViewProbeGeometry
  const options: ProbeTraceOptions = {
    cursor: [-1, -1],
    size: [64, 32],
    frozen: false,
    importance: false,
    tonemapped: false,
    depthTested: false,
    tone: [],
  }
  const lines = createGpuLines(gpu.device, 4)
  const traces = createProbeTraces(gpu.device)
  const encoder = gpu.device.createCommandEncoder()
  const setupGroups = () =>
    gpu.bindGroups.filter((group) => [...group.entries].some((entry) => entry.binding === 7))
  const image = () => traces.encode(encoder, lines, resources, geometry, 0, options)
  for (let turn = 0; turn < 100 && setupGroups().length === 0; turn++) {
    image()
    await new Promise((resolve) => setImmediate(resolve))
  }
  const groups = setupGroups()
  assert.equal(groups.length, 1, 'the setup kernel compiled and bound its group')
  const kept = [...groups[0].entries].find((entry) => entry.binding === 6)?.resource
  assert.deepEqual(kept, { buffer: mask, offset: 256, size: 256 })
  image()
  image()
  assert.equal(setupGroups().length, 1, 'an image over the same resources makes no group')
  traces.dispose(gpu.device)
  lines.dispose()
})
