import { colorBytesPerSample } from '../../../packages/sdk-browser/src/gpu/core/colorBytes.ts'
import { fragmentInputs, vertexOutputs, workgroupSize } from './entryPointText.ts'
import { limitOf, type CountedLimit } from './limitRules.ts'

/**
 * The limits a device checks of a pass and a pipeline past their bindings (`bindRules.ts`), as the
 * kit's devices check them (`validation.ts`): the colour targets of a pass, a render pipeline or a
 * bundle — their count, and the bytes a sample takes of them, summed as WebGPU sums them
 * (`colorBytesPerSample`, the one table) —; a render pipeline's vertex buffers, their attributes and
 * strides, and the inter-stage variables its vertex stage hands on and its fragment stage takes,
 * counted from the entry points' texts (`entryPointText.ts`); a compute pipeline's workgroup size along
 * each axis and its invocations. Each refusal names the limit it passes.
 */

type Limits = Record<string, number> | undefined
type Stage = { module?: { code?: string }; entryPoint?: string; constants?: Record<string, number> }

/** `count` of `what` within `limit` of `limits`, or refused. */
function within(where: string, what: string, count: number, limit: CountedLimit, limits: Limits) {
  const max = limitOf(limit, limits)
  if (count > max)
    throw new Error(`${where}: ${what} (${count}) exceeds the maximum (${max}, ${limit}).`)
}

/** The colour targets `formats` of a pass, a pipeline or a bundle, a hole for a slot left empty: no more
 *  than `maxColorAttachments`, their bytes a sample within `maxColorAttachmentBytesPerSample`. */
export function checkColorTargets(
  where: string,
  formats: readonly (GPUTextureFormat | null | undefined)[],
  limits: Limits,
) {
  within(where, 'the color attachments', formats.length, 'maxColorAttachments', limits)
  const bytes = colorBytesPerSample(formats.map((format) => format ?? undefined))
  within(
    where,
    'the color attachment bytes per sample',
    bytes,
    'maxColorAttachmentBytesPerSample',
    limits,
  )
}

/** The code and entry point of a stage whose text the kit holds, none else. */
const textOf = (stage: Stage | undefined) =>
  typeof stage?.module?.code === 'string' && stage.entryPoint
    ? { code: stage.module.code, entryPoint: stage.entryPoint }
    : undefined

/** What a device checks of render pipeline `d` past its layout: its colour targets, its vertex buffers,
 *  and the inter-stage variables of its two stages — a point list takes one of the vertex stage's. */
export function checkRenderPipelineLimits(
  d: {
    label?: string
    vertex?: Stage & { buffers?: Iterable<GPUVertexBufferLayout | null | undefined> }
    fragment?: Stage & { targets?: Iterable<GPUColorTargetState | null> }
    primitive?: { topology?: GPUPrimitiveTopology }
  },
  limits: Limits,
) {
  const where = `[RenderPipeline "${d.label ?? ''}"]`
  if (d.fragment?.targets)
    checkColorTargets(
      where,
      [...d.fragment.targets].map((target) => target?.format),
      limits,
    )
  const buffers = [...(d.vertex?.buffers ?? [])]
  within(where, 'the vertex buffers', buffers.length, 'maxVertexBuffers', limits)
  let attributes = 0
  for (const buffer of buffers) {
    if (!buffer) continue
    attributes += [...buffer.attributes].length
    within(
      where,
      'a vertex buffer stride',
      buffer.arrayStride,
      'maxVertexBufferArrayStride',
      limits,
    )
  }
  within(where, 'the vertex attributes', attributes, 'maxVertexAttributes', limits)
  const vertex = textOf(d.vertex),
    fragment = textOf(d.fragment)
  const points = d.primitive?.topology === 'point-list' ? 1 : 0
  if (vertex) {
    const handed = vertexOutputs(vertex.code, vertex.entryPoint) + points
    within(
      where,
      'the vertex stage inter-stage variables',
      handed,
      'maxInterStageShaderVariables',
      limits,
    )
  }
  if (fragment) {
    const taken = fragmentInputs(fragment.code, fragment.entryPoint)
    within(
      where,
      'the fragment stage inter-stage variables',
      taken,
      'maxInterStageShaderVariables',
      limits,
    )
  }
}

const AXES = [
  ['x', 'maxComputeWorkgroupSizeX'],
  ['y', 'maxComputeWorkgroupSizeY'],
  ['z', 'maxComputeWorkgroupSizeZ'],
] as const satisfies readonly (readonly [string, CountedLimit])[]

/** What a device checks of compute pipeline `d`'s workgroup: each axis within its limit and their
 *  product within the invocations; an axis the text computes is not checked, nor then the product. */
export function checkComputePipelineLimits(d: { label?: string; compute?: Stage }, limits: Limits) {
  const stage = textOf(d.compute)
  const size = stage && workgroupSize(stage.code, stage.entryPoint, d.compute?.constants)
  if (!size) return
  const where = `[ComputePipeline "${d.label ?? ''}"]`
  AXES.forEach(([axis, limit], k) => {
    const value = size[k]
    if (value !== undefined) within(where, `the workgroup size ${axis}`, value, limit, limits)
  })
  const [x, y, z] = size
  if (x !== undefined && y !== undefined && z !== undefined)
    within(
      where,
      'the workgroup invocations',
      x * y * z,
      'maxComputeInvocationsPerWorkgroup',
      limits,
    )
}
