import { simulateComputeDispatch, type ComputeBind, type FakeImage } from './fakeCompute.ts'
import { resolveStamped } from './fakeBuffers.ts'
import { createUsageScope } from './scopeRules.ts'
import type {
  FakeCopy,
  FakeDeviceOptions,
  FakeDispatch,
  FakeResolve,
  FakeTextureBufferCopy,
  FakeTextureCopy,
  KernelGroups,
} from './fakeRecords.ts'
import { renderPass, type FakeDraw, type FakePass, type PassCommands } from './fakeRenderPass.ts'
import { copyTexels } from './fakeResources.ts'
import { taking } from './takenArgs.ts'
import {
  TIMED_APART,
  TIMED_ENCODER,
} from '../../../packages/sdk-browser/src/diagnostic/time/gpu/timedEncoder.ts'

/** A pass carrying one timestamp alone throws: what lost the device on Apple's GPUs, and what the
 *  engine never writes (`withTimestamps`). */
function refuseOneTimestamp(stamps?: GPUComputePassTimestampWrites) {
  if (
    stamps &&
    (stamps.beginningOfPassWriteIndex === undefined) !== (stamps.endOfPassWriteIndex === undefined)
  )
    throw new Error('A pass carries one timestamp alone')
}

/** What the encoders of one device record, in the order they were encoded. */
export type EncoderRecords = {
  draws: FakeDraw[]
  passes: FakePass[]
  /** Each compute pass, by its label, and every command it took, with its arguments. */
  computePasses: Array<{ label?: string; commands: PassCommands }>
  /** Every pass descriptor begun, render and compute, in order. */
  passDescriptors: Array<GPURenderPassDescriptor | GPUComputePassDescriptor | undefined>
  /** Every command that opens a GPU encoder of its own, in order: `compute <label>`, `render
   *  <label>`, `clear`, `copy`, `resolve` — what a test counts passes and their boundaries on. */
  commands: string[]
  dispatches: FakeDispatch[]
  copies: FakeCopy[]
  /** Each `clearBuffer`, its range as asked: `size` undefined to the buffer's end. */
  clears: Array<{ buffer: GPUBuffer; offset: number; size?: number }>
  textureCopies: FakeTextureCopy[]
  textureBufferCopies: FakeTextureBufferCopy[]
  resolves: FakeResolve[]
  /** Each image of the camera's cut, in order: the pages it drew from (`FakeImage`). */
  images: FakeImage[]
}

/**
 * The command encoders of `fakeDevice()`: each records what it encodes in `records`, copies and
 * clears move the buffers' bytes, and each compute dispatch runs its kernel's CPU double
 * (`fakeCompute.ts`) on the bound buffers — `packed` the DAG the selection reads when the session
 * uploads none, `kernel` a test's own double. `failVisPass` refuses the first visibility pass at its
 * beginning. Every pass is encoded under the device's usage scopes (`scopeRules.ts`); a `deferred`
 * device runs the work when its command buffer is submitted; a `timed` device's encoders
 * answer as the timed ones do.
 */
export function createFakeCommandEncoderFactory(
  records: EncoderRecords,
  {
    packed,
    failVisPass = false,
    deferred = false,
    timed = false,
    timedApart = false,
    kernel,
  }: Pick<
    FakeDeviceOptions,
    'packed' | 'failVisPass' | 'deferred' | 'timed' | 'timedApart' | 'kernel'
  >,
) {
  const { passDescriptors, commands, dispatches, copies, textureCopies } = records
  let computeBind: ComputeBind | undefined,
    computeOffsets: readonly number[] | undefined,
    computePipeline: { entryPoint: string } | undefined,
    visPassFails = failVisPass
  // Every group the open compute pass has set, by its index, with its offsets: a test's double
  // reads them. A pass begins with none, as a device's does.
  const computeGroups: KernelGroups = []
  return () => {
    // The work the encoder holds until its command buffer is submitted, deferred.
    const ops: Array<() => void> = []
    const act = (op: () => void) => (deferred ? void ops.push(op) : op())
    return {
      [TIMED_ENCODER]: timed,
      [TIMED_APART]: timedApart,
      beginRenderPass: (desc?: GPURenderPassDescriptor) => {
        refuseOneTimestamp(desc?.timestampWrites)
        if (visPassFails && desc?.label === 'Trillion3D visibility primary') {
          visPassFails = false
          throw new Error('VIS_FAIL')
        }
        passDescriptors.push(desc)
        commands.push(`render ${desc?.label ?? ''}`)
        return renderPass(desc, records)
      },
      beginComputePass: (desc?: GPUComputePassDescriptor) => {
        refuseOneTimestamp(desc?.timestampWrites)
        computeGroups.length = 0
        const pass = passDescriptors.push(desc) - 1,
          taken: PassCommands = []
        records.computePasses.push({ label: desc?.label, commands: taken })
        commands.push(`compute ${desc?.label ?? ''}`)
        // Each dispatch is a usage scope: one reading its arguments from a buffer a group set binds
        // writable is refused, and so is one whose pipeline's groups are not all set, with its layouts.
        const scope = createUsageScope('compute')
        const run = (call: Omit<FakeDispatch, 'pass' | 'entryPoint'>) => {
          const entryPoint = computePipeline?.entryPoint ?? ''
          scope.dispatch(entryPoint)
          if (call.buffer) scope.indirect(call.buffer, entryPoint)
          dispatches.push({ pass, entryPoint, ...call })
          const [pipeline, bind, offsets] = [computePipeline, computeBind, computeOffsets]
          const groups = computeGroups.slice()
          act(
            kernel?.(entryPoint, bind, offsets, { ...call, groups, pipeline }) ??
              (() =>
                simulateComputeDispatch(
                  pipeline,
                  bind,
                  packed,
                  offsets,
                  call.direct,
                  call.rows,
                  records.images,
                )),
          )
        }
        return taking(
          {
            setPipeline(next: { entryPoint: string }) {
              computePipeline = next
              scope.pipeline(next)
            },
            // Dynamic offsets count: plan expansion reads the uniform region of ITS pass, and two
            // passes follow each other in the same compute pass.
            setBindGroup(
              i: number,
              group: typeof computeBind,
              offsets?: readonly number[],
              _start?: number,
              taken?: number,
            ) {
              computeBind = group
              computeOffsets = offsets
              computeGroups[i] = { bind: group, offsets: offsets?.slice() }
              scope.setBindGroup(i, group, offsets, taken)
            },
            // Kernels that spread over the live-cluster list go through here: the double replays the
            // same kernel whichever path the GPU launches it on.
            dispatchWorkgroupsIndirect: (buffer: GPUBuffer, offset: number) =>
              run({ buffer, offset }),
            // A grid of no workgroup runs nothing, and the device warns ("DispatchWorkgroups with a
            // workgroup count of 0"): the engine encodes none, and the kit refuses it.
            dispatchWorkgroups(x: number, y = 1, z = 1) {
              if (!(x > 0 && y > 0 && z > 0))
                throw new Error(
                  `${computePipeline?.entryPoint}: a dispatch of ${x}×${y}×${z} workgroups`,
                )
              run({ direct: x, ...(y > 1 && { rows: y }) })
            },
            pushDebugGroup() {},
            popDebugGroup() {},
            end() {},
          },
          taken,
        )
      },
      clearBuffer(buffer: GPUBuffer & { data?: Uint8Array }, offset = 0, size?: number) {
        commands.push('clear')
        records.clears.push({ buffer, offset, size })
        act(() =>
          buffer.data?.fill(0, offset, size === undefined ? buffer.data.length : offset + size),
        )
      },
      copyBufferToBuffer(
        from: GPUBuffer,
        fromOffset: number,
        to: GPUBuffer,
        toOffset: number,
        size: number,
      ) {
        commands.push('copy')
        copies.push({ from, fromOffset, to, toOffset, size })
        const source = (from as { data?: Uint8Array }).data,
          target = (to as { data?: Uint8Array }).data
        if (source && target)
          act(() => target.set(source.subarray(fromOffset, fromOffset + size), toOffset))
      },
      copyTextureToBuffer(
        source: GPUTexelCopyTextureInfo,
        destination: GPUTexelCopyBufferInfo,
        size: GPUExtent3D,
      ) {
        commands.push('copy')
        records.textureBufferCopies.push({ source, destination, size })
      },
      copyBufferToTexture(
        source: GPUTexelCopyBufferInfo,
        destination: GPUTexelCopyTextureInfo,
        size: GPUExtent3D,
      ) {
        commands.push('copy')
        records.textureBufferCopies.push({ source, destination, size })
      },
      copyTextureToTexture(
        from: GPUTexelCopyTextureInfo,
        to: GPUTexelCopyTextureInfo,
        size: GPUExtent3D,
      ) {
        commands.push('copy')
        textureCopies.push({ from, to, size })
        act(() => copyTexels(from, to, size))
      },
      resolveQuerySet(
        querySet: GPUQuerySet,
        first: number,
        count: number,
        destination: GPUBuffer,
        offset: number,
      ) {
        commands.push('resolve')
        records.resolves.push({ querySet, first, count, destination, offset })
        act(resolveStamped(querySet, first, count, destination, offset))
      },
      finish: () => (deferred ? { ops } : {}),
    }
  }
}
