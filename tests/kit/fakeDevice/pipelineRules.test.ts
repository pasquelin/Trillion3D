// The kit's device checks a pass and a pipeline against the limits past their bindings, as WebGPU does
// (`pipelineRules.ts`), at its defaults or at those a test grants: the colour targets' count and bytes
// a sample — the lit front layer's five targets take 40, past the 32 a default device grants —, the
// inter-stage variables of each stage, the vertex buffers, their attributes and strides, a workgroup's
// size and invocations. Each refusal is the test's own (`assertRefused`), its valid twin let through.
import test from 'node:test'
import { fakeDevice } from './fakeDevice.ts'
import { assertRefused } from '../gpuErrors.ts'

/** The lit front layer's targets: covering depth, flags, normal, lobes, base colour. */
const FRONT_LIT: GPUTextureFormat[] = [
  'r32float',
  'r32uint',
  'rgba16float',
  'rgba32uint',
  'rgba16float',
]

const STAGES = `@vertex fn vs()->@builtin(position) vec4f{return vec4f(0.0);}
@fragment fn fs(){}`

/** What a test sets of a render pipeline: any member, and any part of its vertex stage. */
type Extra = Partial<Omit<GPURenderPipelineDescriptor, 'vertex'>> & {
  vertex?: Partial<GPUVertexState>
}

/** A render pipeline of `code` on `device`, its fragment stage writing `formats`, `extra` beside —
 *  its vertex stage the module's `vs` under what `extra` sets of it. */
function render(device: GPUDevice, formats: GPUTextureFormat[], extra: Extra = {}, code = STAGES) {
  const module = device.createShaderModule({ code })
  const { vertex, ...rest } = extra
  return device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [] }),
    vertex: { module, entryPoint: 'vs', ...vertex },
    fragment: { module, entryPoint: 'fs', targets: formats.map((format) => ({ format })) },
    ...rest,
  })
}

test('a pipeline holds eight colour targets of 32 bytes a sample at the defaults, more where granted', () => {
  const { device } = fakeDevice()
  const bytes = (count: number) => Array<GPUTextureFormat>(count).fill('r8unorm')
  assertRefused(() => render(device, bytes(9)), /color attachments \(9\) exceeds the maximum \(8/)
  render(device, bytes(8))
  assertRefused(() => render(device, FRONT_LIT), /bytes per sample \(40\) exceeds the maximum \(32/)
  render(device, FRONT_LIT.slice(0, 4))
  render(fakeDevice({ limits: { maxColorAttachmentBytesPerSample: 64 } }).device, FRONT_LIT)
})

test('a pass and a bundle are held to the same colour targets', () => {
  const { device } = fakeDevice()
  assertRefused(
    () => device.createRenderBundleEncoder({ colorFormats: FRONT_LIT }),
    /\[RenderBundleEncoder\]: the color attachment bytes per sample \(40\)/,
  )
  device.createRenderBundleEncoder({ colorFormats: FRONT_LIT.slice(0, 4) })
  const usage = GPUTextureUsage.RENDER_ATTACHMENT
  const views = FRONT_LIT.map((format) =>
    device.createTexture({ size: [4, 4], format, usage }).createView(),
  )
  const pass = (count: number) =>
    device.createCommandEncoder().beginRenderPass({
      colorAttachments: views
        .slice(0, count)
        .map((view) => ({ view, loadOp: 'clear' as const, storeOp: 'store' as const })),
    })
  assertRefused(() => pass(5), /\[RenderPass\]: the color attachment bytes per sample \(40\)/)
  pass(4).end()
})

/** Stages handing `count` variables on, the fragment one reading its front face where `face`. */
const interStage = (count: number, face = false) => {
  const members = Array.from({ length: count }, (_, k) => `@location(${k}) v${k}:vec4f`).join(',')
  return `struct Out{@builtin(position) p:vec4f,${members},}
@vertex fn vs()->Out{var o:Out;return o;}
@fragment fn fs(in:Out${face ? ',@builtin(front_facing) f:bool' : ''}){}`
}

test('each stage hands on or takes sixteen inter-stage variables, a front face or a point list one of them', () => {
  const { device } = fakeDevice()
  const stages = (count: number, face = false, extra: Partial<GPURenderPipelineDescriptor> = {}) =>
    render(device, ['rgba8unorm'], extra, interStage(count, face))
  assertRefused(
    () => stages(17),
    /vertex stage inter-stage variables \(17\) exceeds the maximum \(16/,
  )
  stages(16)
  assertRefused(() => stages(16, true), /fragment stage inter-stage variables \(17\)/)
  stages(15, true)
  const points = { primitive: { topology: 'point-list' as const } }
  assertRefused(() => stages(16, false, points), /vertex stage inter-stage variables \(17\)/)
  stages(15, false, points)
})

test('a pipeline reads eight vertex buffers, sixteen attributes, strides of 2048 bytes at most', () => {
  const { device } = fakeDevice()
  const attribute = (shaderLocation: number): GPUVertexAttribute => ({
    format: 'float32',
    offset: 0,
    shaderLocation,
  })
  const buffers = (count: number, attributes = 0, arrayStride = 4) =>
    render(device, ['rgba8unorm'], {
      vertex: {
        buffers: Array.from({ length: count }, (_, k) => ({
          arrayStride,
          attributes: k === 0 ? Array.from({ length: attributes }, (_, a) => attribute(a)) : [],
        })),
      },
    })
  assertRefused(() => buffers(9), /the vertex buffers \(9\) exceeds the maximum \(8/)
  buffers(8)
  assertRefused(() => buffers(1, 17), /the vertex attributes \(17\) exceeds the maximum \(16/)
  buffers(1, 16)
  assertRefused(
    () => buffers(1, 1, 2052),
    /a vertex buffer stride \(2052\) exceeds the maximum \(2048/,
  )
  buffers(1, 1, 2048)
})

test('a workgroup holds 256 invocations, 256 along x and y and 64 along z, its overrides read', () => {
  const compute = (
    code: string,
    constants?: Record<string, number>,
    limits?: Record<string, number>,
  ) => {
    const { device } = fakeDevice({ limits })
    const module = device.createShaderModule({ code })
    return device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [] }),
      compute: { module, entryPoint: 'main', ...(constants && { constants }) },
    })
  }
  const sized = (size: string) => `@compute @workgroup_size(${size}) fn main(){}`
  assertRefused(
    () => compute(sized('512')),
    /the workgroup size x \(512\) exceeds the maximum \(256/,
  )
  assertRefused(
    () => compute(sized('8, 8, 128')),
    /the workgroup size z \(128\) exceeds the maximum \(64/,
  )
  assertRefused(
    () => compute(sized('16, 16, 2')),
    /the workgroup invocations \(512\) exceeds the maximum \(256/,
  )
  compute(sized('16, 16'))
  const override = `override WG: u32 = 64;\n${sized('WG')}`
  compute(override)
  assertRefused(() => compute(override, { WG: 512 }), /the workgroup size x \(512\)/)
  assertRefused(() => compute(`const N = 300u;\n${sized('N')}`), /the workgroup size x \(300\)/)
  // A size the text computes is not read, so not refused.
  compute(sized('WG * 8'))
  compute(sized('512'), undefined, {
    maxComputeWorkgroupSizeX: 512,
    maxComputeInvocationsPerWorkgroup: 512,
  })
})
