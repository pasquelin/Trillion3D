// A disoccluded render texel restarts its own pixels and no other, the shading analysis on a grid
// of 2×2 or on the render texels: the shipped history update (`taaResolveShader`) run on Dawn over a
// history twice the render size, on a fixed analysis — every grid texel keeping its history —
// twice, once with every reprojection word kept and once with one texel's disoccluded. The pixels
// whose colour or validity differs between the two are the four of that texel, the other three
// texels of its grid texel's quad untouched. A mutant that reads the word at the quad's first texel,
// as a pooled analysis would, moves them: the proof sees it.
//
//   node bench/dawn/proofs.ts tests/gpu/taa/analysis-grid-restart.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDENTITY_MATRIX4 } from '../../../packages/math/src/matrix/matrix4.ts'
import {
  TAA_BINDINGS,
  createTaaLayout,
} from '../../../packages/sdk-browser/src/post/taa/bindingsWgsl.ts'
import { taaResolveShader } from '../../../packages/sdk-browser/src/post/taa/resolveWgsl.ts'
import { writeTaaView } from '../../../packages/sdk-browser/src/post/taa/view.ts'
import { createTaaFrameState } from '../../../packages/sdk-browser/src/post/taa/frameState.ts'
import {
  TAA_LEVEL_KNOBS,
  type AnalysisStep,
} from '../../../packages/sdk-browser/src/post/taa/levels.ts'
import { postSamplers } from '../../../packages/sdk-browser/src/gpu/core/postSamplers.ts'
import { TEMPORAL_DEFAULTS } from '../../../packages/sdk-core/src/contracts/temporalOptions.ts'
import type { EngineCamera } from '../../../packages/sdk-browser/src/camera/engineCamera.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { filledTexture, textureBytes } from './analysisGridKit.ts'

/** The render grid, the history at twice it, and the texel disoccluded: not its quad's first. */
const RENDER = 4,
  HISTORY = 8,
  DISOCCLUDED = [1, 2] as const
/** A zero reprojection vector (`encodeVector`), the word a kept texel's; and a disoccluded one's. */
const ZERO_VECTOR = 0x7fff7fff,
  DISOCCLUDED_WORD = 2

const bytes = (data: ArrayBufferView) => new Uint8Array(data.buffer as ArrayBuffer)
const filled = (count: number, value: number) => new Uint32Array(count).fill(value)

/** The pass uniform of a still view with a history, at the lowest level (no anti-aliaser, no
 *  field), the analysis on a grid of `step`. */
function uniformOf(device: GPUDevice, step: AnalysisStep) {
  const uniform = device.createBuffer({
    size: 4096,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const state = createTaaFrameState()
  state.hasHistory = true
  state.before = {
    viewProjection: new Float64Array(IDENTITY_MATRIX4),
    eye: new Float64Array(3),
    image: 1,
  }
  const projection = new Float64Array(16)
  projection[0] = projection[5] = 1
  projection[11] = -1
  projection[14] = 0.1
  const cam = { viewProjection: IDENTITY_MATRIX4, eye: [0, 0, 0], projection, perspective: 1 }
  const knobs = TAA_LEVEL_KNOBS.low
  const history = {
    width: HISTORY,
    height: HISTORY,
    scale: 1,
    field: false,
    fieldSpeed: 0,
    resurrects: false,
    settings: TEMPORAL_DEFAULTS,
  }
  const grid = Math.ceil(RENDER / step)
  writeTaaView(
    device,
    uniform,
    state,
    cam as unknown as EngineCamera,
    [RENDER, RENDER],
    [HISTORY, HISTORY],
    [RENDER, RENDER],
    false,
    false,
    false,
    null,
    0,
    knobs,
    knobs.work,
    1,
    history,
    1,
    undefined,
    { grid: [grid, grid], step },
  )
  return uniform
}

/** The update's colour and validity bytes, each pixel's twelve, over a history of a colour and a
 *  scene colour each the same everywhere, the reprojection words `words`, on a grid of `step`, the
 *  update's text `code`. */
async function update(device: GPUDevice, code: string, step: AnalysisStep, words: Uint32Array) {
  const grid = Math.ceil(RENDER / step)
  const halves = (r: number, g: number, b: number, a: number) =>
    new Uint32Array([r | (g << 16), b | (a << 16)])
  const scene = new Uint32Array(RENDER * RENDER * 2)
  for (let i = 0; i < RENDER * RENDER; i++) scene.set(halves(0x3400, 0x3800, 0x3a00, 0x3c00), i * 2)
  const sceneColor = device.createBuffer({
    size: scene.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(sceneColor, 0, scene)
  const history = filledTexture(
    device,
    'rgba16float',
    HISTORY,
    HISTORY,
    bytes(filled(HISTORY * HISTORY * 2, 0).map((_, k) => (k % 2 ? 0x3c000000 : 0x30003c00))),
    8,
  )
  const validity = filledTexture(
    device,
    'rgba8unorm',
    HISTORY,
    HISTORY,
    bytes(filled(HISTORY * HISTORY, 0xffffffff)),
    4,
  )
  // Every grid texel keeps its history: rejection and lift one, no validity drop, no bit.
  const rejection = filledTexture(
    device,
    'rgba8unorm',
    grid,
    grid,
    bytes(filled(grid * grid, 0x0000ffff)),
    4,
  )
  const render = (value: number, format: GPUTextureFormat = 'r32uint') =>
    filledTexture(
      device,
      format,
      RENDER,
      RENDER,
      bytes(filled(RENDER * RENDER, value)),
      4,
    ).createView()
  const out = (format: GPUTextureFormat) =>
    device.createTexture({
      size: { width: HISTORY, height: HISTORY },
      format,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
    })
  const [colorOut, validityOut] = [out('rgba16float'), out('rgba8unorm')]
  const layout = createTaaLayout(device, {
    filtered: false,
    half: false,
    color: 'rgba16float',
    validity: 'rgba8unorm',
  })
  const pipeline = await device.createComputePipelineAsync({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: { module: device.createShaderModule({ code }), entryPoint: 'resolve' },
  })
  const resources: Partial<Record<keyof typeof TAA_BINDINGS, GPUBindingResource>> = {
    sceneColor: { buffer: sceneColor },
    history: history.createView(),
    historySampler: postSamplers(device).clamped,
    rejection: rejection.createView(),
    reprojected: filledTexture(device, 'r32uint', RENDER, RENDER, bytes(words), 4).createView(),
    vectors: render(ZERO_VECTOR),
    antiAliasing: render(0, 'rgba8uint'),
    view: { buffer: uniformOf(device, step) },
    validityHistory: validity.createView(),
    historyResurrected: history.createView(),
    validityResurrected: validity.createView(),
    jacobian: render(0),
    boundary: render(0),
    historyOut: colorOut.createView(),
    validityOut: validityOut.createView(),
  }
  const group = device.createBindGroup({
    layout,
    entries: Object.entries(resources).map(([name, resource]) => ({
      binding: TAA_BINDINGS[name as keyof typeof TAA_BINDINGS],
      resource: resource!,
    })),
  })
  const encoder = device.createCommandEncoder()
  const pass = encoder.beginComputePass()
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(HISTORY / 8, HISTORY / 8)
  pass.end()
  device.queue.submit([encoder.finish()])
  const [color, valid] = await Promise.all([
    textureBytes(device, colorOut, HISTORY, HISTORY, 8),
    textureBytes(device, validityOut, HISTORY, HISTORY, 4),
  ])
  return { color, valid }
}

/** The history pixels whose colour or validity differs between the update with every word kept and
 *  the one with `DISOCCLUDED` disoccluded, on a grid of `step`, the update's text `code`. */
async function restarted(device: GPUDevice, code: string, step: AnalysisStep) {
  const kept = filled(RENDER * RENDER, 0)
  const disoccluded = kept.slice()
  disoccluded[DISOCCLUDED[0] + RENDER * DISOCCLUDED[1]] = DISOCCLUDED_WORD
  const [a, b] = [
    await update(device, code, step, kept),
    await update(device, code, step, disoccluded),
  ]
  const pixels: string[] = []
  for (let p = 0; p < HISTORY * HISTORY; p++) {
    const differs = (x: Uint8Array, y: Uint8Array, n: number) =>
      x.subarray(p * n, p * n + n).some((v, k) => v !== y[p * n + k])
    if (differs(a.color, b.color, 8) || differs(a.valid, b.valid, 4))
      pixels.push(`${p % HISTORY},${Math.floor(p / HISTORY)}`)
  }
  return pixels
}

test('a disoccluded render texel restarts its own pixels and no other, on either grid', async () => {
  const shipped = taaResolveShader(false, 'rgba16float', { validity: 'rgba8unorm' })
  const from = 'let word=textureLoad(reprojected,dilatedAt,0).r;'
  assert.ok(shipped.includes(from), 'the update no longer reads the word at its texel')
  const mutant = shipped.replace(
    from,
    'let word=textureLoad(reprojected,analysisCell(dilatedAt)*2,0).r;',
  )
  const result = (await runOnDawn(
    () =>
      runOnDevice(async (device, _events, out: Record<string, unknown>) => {
        out.grid = await restarted(device, shipped, 2)
        out.fine = await restarted(device, shipped, 1)
        out.mutant = await restarted(device, mutant, 2)
      }),
    undefined,
  )) as { grid: string[]; fine: string[]; mutant: string[]; error?: string; errors?: string[] }
  assert.equal(result.error ?? null, null, String(result.error))
  assert.deepEqual(result.errors, [])
  // The texel (1, 2) covers the history pixels (2, 4) to (3, 5).
  const own = ['2,4', '3,4', '2,5', '3,5']
  assert.deepEqual(result.grid, own, 'on the grid of 2×2')
  assert.deepEqual(result.fine, own, 'on the render texels')
  assert.notDeepEqual(result.mutant, own, 'the mutant that pools the word passes')
  console.log('restart: the pixels the mutant restarts', result.mutant)
})
