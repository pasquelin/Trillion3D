import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'
import { bufferEntries, computeBufferEntries } from '../../gpu/core/computeBindings.ts'
import { groupWidth, groupWidthConstants } from '../../gpu/dispatch/grid.ts'
import { heldGroup } from '../../gpu/bind/bindIdentity.ts'
import { RASTER_PASSES, type RasterPass } from '../raster/contract.ts'
import { decodeArgsAt } from './contract.ts'
import { decodePlanSource, decodeSource } from './decodeWgsl.ts'

/** What the decode reads and writes, buffer by buffer in the bindings' order (`DECODE_BINDING`):
 *  the list of visible clusters and the cluster records the cut holds, the roots' worlds, the
 *  placements' records and results, the decoded clusters, the work buffer and, for the copies'
 *  variant alone, the copies' fade groups (`fades`); and the dispatch arguments the plan writes
 *  (`args`, `DECODE_ARGS_BYTES`). */
export type DecodeInputs = {
  visible: GPUBuffer
  info: GPUBuffer
  rootWorlds: GPUBuffer
  placements: GPUBuffer
  outputs: GPUBuffer
  pages: GPUBuffer
  work: GPUBuffer
  fades?: GPUBuffer
  args: GPUBuffer
}

/** The decode's bindings' kinds, in their order: the writable ones the decoded clusters and the work
 *  buffer; the last, the copies' fade groups, the copies' variant's alone. */
const KINDS = [
  'read-only-storage',
  'read-only-storage',
  'read-only-storage',
  'read-only-storage',
  'read-only-storage',
  'storage',
  'storage',
  'read-only-storage',
] as const satisfies readonly GPUBufferBindingType[]
/** The plan's: the list read, the work buffer and the arguments written. */
const PLAN_KINDS = [
  'read-only-storage',
  'storage',
  'storage',
] as const satisfies readonly GPUBufferBindingType[]

/** The decode's stages, per pass, compiled off the thread; the copies' variant's with `copies`. */
function createDecodeStages(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  planLayout: GPUBindGroupLayout,
  copies: boolean,
) {
  const constants = groupWidthConstants(groupWidth(device.limits))
  const planModule = device.createShaderModule({
    label: 'Trillion3D visible cluster plan',
    code: decodePlanSource(),
  })
  const decodeModule = device.createShaderModule({
    label: `Trillion3D visible cluster decode${copies ? ' of copies' : ''}`,
    code: decodeSource(copies),
  })
  const planPipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [planLayout] })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const stage = (
    modules: GPUShaderModule,
    pipelines: GPUPipelineLayout,
    entry: string,
    pass: RasterPass,
  ) => preparedComputeStage(device, pipelines, modules, entry, { PASS: pass, ...constants }).ask()
  const stages = RASTER_PASSES.map((pass) => ({
    plan: stage(planModule, planPipelineLayout, 'decodePlan', pass),
    decode: stage(decodeModule, pipelineLayout, 'decode', pass),
    deformPlan: stage(planModule, planPipelineLayout, 'deformPlan', pass),
  }))
  return stages
}

/** The groups of the plan and of the decode, each made again when a buffer it names moved: the
 *  decode's `kinds` buffers (the fade groups the copies' variant's alone). */
function createDecodeGroups(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  planLayout: GPUBindGroupLayout,
  kinds: number,
) {
  const held = heldGroup(),
    heldPlan = heldGroup()
  const group = (inputs: DecodeInputs) => {
    const { next } = held.identity
    next[0] = inputs.visible
    next[1] = inputs.info
    next[2] = inputs.rootWorlds
    next[3] = inputs.placements
    next[4] = inputs.outputs
    next[5] = inputs.pages
    next[6] = inputs.work
    next[7] = inputs.fades
    next.length = kinds
    if (held.identity.moved())
      held.group = device.createBindGroup({
        layout,
        entries: bufferEntries(next.slice(0, kinds) as GPUBuffer[]),
      })
    return held.group!
  }
  const planGroup = (inputs: DecodeInputs) => {
    const { next } = heldPlan.identity
    next[0] = inputs.visible
    next[1] = inputs.work
    next[2] = inputs.args
    next.length = PLAN_KINDS.length
    if (heldPlan.identity.moved())
      heldPlan.group = device.createBindGroup({
        layout: planLayout,
        entries: bufferEntries([inputs.visible, inputs.work, inputs.args]),
      })
    return heldPlan.group!
  }
  return { group, planGroup }
}

/**
 * The decode of the visible clusters (`decodeWgsl.ts`): its stages — the plan, the decode of each
 * pass, the deformation's plan — compiled once a device, their groups made again when a buffer they
 * name moved. `encode` puts a pass's decode in a compute pass; the clusters it decodes are then in
 * `inputs.pages` from the index they hold in the list of visible clusters, and the clusters whose
 * vertices a deformation moves are listed in the work buffer (`DEFORM`). The plan's group and the
 * decode's are set in turn at index 0: the decode's dispatch reads its arguments from a buffer
 * only the plan's group binds. With `copies`, the variant of a session that draws copies of models'
 * instances (`decodeSource`), which binds the copies' fade groups (`DecodeInputs.fades`) too: a
 * session that draws none runs the decode of seven buffers.
 */
export function createGpuDecode(device: GPUDevice, copies = false) {
  const kinds = KINDS.slice(0, copies ? KINDS.length : KINDS.length - 1)
  const layout = device.createBindGroupLayout({ entries: computeBufferEntries(kinds) })
  const planLayout = device.createBindGroupLayout({ entries: computeBufferEntries(PLAN_KINDS) })
  const stages = createDecodeStages(device, layout, planLayout, copies)
  // Each pass's stages in the order they run, one list a pass made once (`chain`), and every stage
  // of the decode (`ready`): a frame's reads walk them, never make them.
  const chains = stages.map((s) => [s.plan, s.decode, s.deformPlan] as const)
  const all = chains.flat()
  // A compiled pipeline stays compiled (`PreparedPipeline.ready`): once all are, the answer is kept.
  let compiledAll = false
  const { group, planGroup } = createDecodeGroups(device, layout, planLayout, kinds.length)
  return joined({
    /** Whether every stage is compiled: a pure read, it starts nothing, makes nothing — the binning
     *  and the shadow casters ask it at each frame (`decodeOf`, `vsmProject.ts`). */
    get ready() {
      if (compiledAll) return true
      for (let at = 0; at < all.length; at++) if (!all[at]!.ready) return false
      return (compiledAll = true)
    },
    /** The stages of `pass`'s decode, for `chainReady`: the same list at each frame. */
    chain: (pass: RasterPass) => chains[pass]!,
    /** Settles once every stage is compiled; rejects when the device refuses one. */
    prepare: () => Promise.all(all.map((stage) => stage.prepare())),
    /** The plan and the decode of `pass` over `inputs`, then the plan of its deformation, in `compute`. */
    encode(compute: GPUComputePassEncoder, pass: RasterPass, inputs: DecodeInputs) {
      const s = stages[pass]!
      const plan = s.plan.get(),
        decode = s.decode.get(),
        deformPlan = s.deformPlan.get()
      if (!plan || !decode || !deformPlan) return
      compute.setBindGroup(0, planGroup(inputs))
      compute.setPipeline(plan)
      compute.dispatchWorkgroups(1)
      compute.setBindGroup(0, group(inputs))
      compute.setPipeline(decode)
      compute.dispatchWorkgroupsIndirect(inputs.args, decodeArgsAt(pass))
      compute.setBindGroup(0, planGroup(inputs))
      compute.setPipeline(deformPlan)
      compute.dispatchWorkgroups(1)
    },
  })
}
export type GpuDecode = ReturnType<typeof createGpuDecode>
