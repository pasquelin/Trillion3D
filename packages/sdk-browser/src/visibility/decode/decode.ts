import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'
import { bufferEntries, computeBufferEntries } from '../../gpu/core/computeBindings.ts'
import { groupWidth, groupWidthConstants } from '../../gpu/dispatch/grid.ts'
import { oncePerDeviceKey } from '../../gpu/core/oncePerDevice.ts'
import { forgetGroup, heldGroup } from '../../gpu/bind/bindIdentity.ts'
import { compiledOrSwapped, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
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
/** @internal The decode's layout: its buffers, the copies' fade groups past them in the copies'
 *  variant alone (`copies`). Read by name by `visibility/programIdentity.test.ts`. */
export const decodeLayoutEntries = (copies = false) =>
  computeBufferEntries(KINDS.slice(0, copies ? KINDS.length : KINDS.length - 1))
/** The plan's: the list read, the work buffer and the arguments written. */
const PLAN_KINDS = [
  'read-only-storage',
  'storage',
  'storage',
] as const satisfies readonly GPUBufferBindingType[]

/** The decode's stages on `device`, per pass, prepared off the thread — the copies' variant's with
 *  `copies` —, with the layouts of their groups: each pass's in the order they run, one list a pass
 *  made once (`chains`), and every one (`all`), which a frame's reads walk, never make. Made once a
 *  device and variant (`decodeStagesOf`). */
function createDecodeStages(device: GPUDevice, copies: boolean) {
  const entries = decodeLayoutEntries(copies)
  const layout = device.createBindGroupLayout({ entries })
  const planLayout = device.createBindGroupLayout({ entries: computeBufferEntries(PLAN_KINDS) })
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
  ) => preparedComputeStage(device, pipelines, modules, entry, { PASS: pass, ...constants })
  const stages = RASTER_PASSES.map((pass) => ({
    plan: stage(planModule, planPipelineLayout, 'decodePlan', pass),
    decode: stage(decodeModule, pipelineLayout, 'decode', pass),
    deformPlan: stage(planModule, planPipelineLayout, 'deformPlan', pass),
  }))
  const chains = stages.map((s) => [s.plan, s.decode, s.deformPlan] as const)
  const all = chains.flat()
  // The plain decode is the one draw path: nothing draws the cut in its stead (`prepareDrawPath`),
  // its binning neither clears nor fills the visibility buffer without it (`encodeBinning`), so the
  // frames wait for it — the session's, made at prepare, before its first image. The copies'
  // variant has the plain decode drawing the copies in its stead (`decodeOf`): its owner swaps it in
  // (`GpuDecode.compiled`).
  if (!copies) for (const pipeline of all) pipeline.ask()
  return { kinds: entries.length, layout, planLayout, stages, chains, all }
}

/** The decode's stages of `device` and variant (`createDecodeStages`), one set every decode of it
 *  binds — the session's, the casters', the imprints' —: a decode made after the session's first image
 *  finds the stages the session's prepare compiled, asks nothing and holds no frame, where stages of
 *  its own, the same pipelines found in the device's keep (`pipelineCache.ts`), were asked again and
 *  held the frame that made them until their compile's promise settled. */
const decodeStagesOf = oncePerDeviceKey(createDecodeStages)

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
  const forget = () => {
    forgetGroup(held)
    forgetGroup(heldPlan)
  }
  return { group, planGroup, forget }
}

/**
 * The decode of the visible clusters (`decodeWgsl.ts`): its stages — the plan, the decode of each
 * pass, the deformation's plan — made and compiled once a device, shared by every decode of it
 * (`decodeStagesOf`); its groups its own, made again when a buffer they name moved. `encode` puts
 * a pass's decode in a compute pass; the clusters it decodes are then in `inputs.pages` from the
 * index they hold in the list of visible clusters, and the clusters whose vertices a deformation
 * moves are listed in the work buffer (`DEFORM`). The plan's group and the
 * decode's are set in turn at index 0: the decode's dispatch reads its arguments from a buffer
 * only the plan's group binds. With `copies`, the variant of a session that draws copies of models'
 * instances (`decodeSource`), which binds the copies' fade groups (`DecodeInputs.fades`) too: a
 * session that draws none runs the decode of seven buffers. The plain decode's stages are asked as
 * they are first made, the frames waiting for them — nothing draws the cut in their stead —; the
 * copies' variant's are its owner's to swap in (`compiled`), the plain decode drawing the copies
 * meanwhile.
 */
export function createGpuDecode(device: GPUDevice, copies = false) {
  const { kinds, layout, planLayout, stages, chains, all } = decodeStagesOf(device, copies)
  // A compiled pipeline stays compiled (`PreparedPipeline.ready`): once all are, that is kept.
  let compiledAll = false
  const { group, planGroup, forget } = createDecodeGroups(device, layout, planLayout, kinds)
  return joined({
    /** Whether every stage is compiled: a pure read, it starts nothing, makes nothing — the binning
     *  and the shadow casters ask it at each frame (`decodeOf`, `pagedShadowProject.ts`). */
    get ready() {
      if (compiledAll) return true
      for (let at = 0; at < all.length; at++) if (!all[at]!.ready) return false
      return (compiledAll = true)
    },
    /** Whether every stage is compiled, each that is not swapped in (`compiledOrSwapped`): asked
     *  before the session's first image, which waits for it; started after it, no frame held — the
     *  caller draws without it meanwhile, a page's read waits for it (`swapsSettled`) —, `gate` told
     *  `cause` once it lands, each compile followed once. Once all are compiled, a read alone. */
    compiled(gate: LandingGate, cause: number) {
      if (compiledAll) return true
      let landed = true
      for (let at = 0; at < all.length; at++)
        if (!compiledOrSwapped(device, all[at]!, gate, cause)) landed = false
      return (compiledAll = landed)
    },
    /** The stages of `pass`'s decode, for `listSwapped`: the same list at each frame. */
    chain: (pass: RasterPass) => chains[pass]!,
    /** Every stage, each read on its own by a compile asked ahead (`compileOf`). */
    stages: all,
    /** Settles once every stage is compiled; rejects when the device refuses one. */
    prepare: () => Promise.all(all.map((stage) => stage.prepare())),
    /** Its groups and what they name let go — a buffer they name replaced while it does not run —:
     *  made again at its next encode. */
    forget,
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
