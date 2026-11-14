// The TAA pixel's reads on the device (`taaPixel.ts`, #1598): the history update's and the shading
// rejection's programs as the engine made them, rewritten to run for one pixel and noted
// (`taaPixelText.ts`), each made once a program into a pipeline over the layout of the engine's own
// group 0 (`getBindGroupLayout`) and a group of its own; dispatched after the image, over the groups
// the engine bound for its last dispatch of each (`taaPixelCapture.ts`), in one submit, uncounted.
// Neither program stores to a texture of the engine: each stops at its last cut before its stores.
import type { BenchGpu } from '../machine/device.ts'
import { taaDispatches, type TaaDispatch, type TaaKind } from './taaPixelCapture.ts'
import {
  OWN_GROUP,
  REJECT_WORDS,
  rewriteRejection,
  rewriteUpdate,
  UPDATE_WORDS,
} from './taaPixelText.ts'

const LABEL = 'bench taa-pixel'
/** The programs in the order of their words. */
export const TAA_KINDS: TaaKind[] = ['update', 'reject']
const BYTES = (UPDATE_WORDS + REJECT_WORDS) * 4

/** A program's pipeline made for the engine's one it was rewritten from, or why there is none. */
type Made = {
  from: object
  pipeline: GPUComputePipeline
  own: GPUBindGroupLayout
  missing: string[]
}
const made: Partial<Record<TaaKind, Made | { from: object; refused: string }>> = {}

/** Makes the pipeline of each program the engine dispatched and none is made for, off the frame: its text rewritten
 *  (`rewriteUpdate`, `rewriteRejection`), its constants the engine's, its group 0's layout the engine pipeline's. */
export function prepareTaa(device: GPUDevice) {
  for (const kind of TAA_KINDS) {
    const dispatch = taaDispatches[kind]
    if (!dispatch || made[kind]?.from === dispatch.pipeline) continue
    const from = dispatch.pipeline
    const rewritten = (kind === 'update' ? rewriteUpdate : rewriteRejection)(dispatch.program.code)
    if (!rewritten.entry) {
      made[kind] = {
        from,
        refused: `its entry is not the one read: ${rewritten.missing.join(', ')}`,
      }
      continue
    }
    if (dispatch.groups.length !== OWN_GROUP) {
      made[kind] = { from, refused: `it binds ${dispatch.groups.length} groups, not ${OWN_GROUP}` }
      continue
    }
    device.pushErrorScope('validation')
    const own = device.createBindGroupLayout({
      label: LABEL,
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    })
    const layout = device.createPipelineLayout({
      bindGroupLayouts: [from.getBindGroupLayout(0), own],
    })
    const module = device.createShaderModule({ label: `${LABEL} ${kind}`, code: rewritten.code })
    const pipeline = device.createComputePipeline({
      label: `${LABEL} ${kind}`,
      layout,
      compute: { module, entryPoint: rewritten.entry, constants: dispatch.program.constants },
    })
    const missing = rewritten.missing
    made[kind] = { from, refused: 'still compiling' }
    void device.popErrorScope().then((error) => {
      made[kind] = error
        ? { from, refused: `it did not compile: ${error.message.slice(0, 600)}` }
        : { from, pipeline, own, missing }
    })
  }
}

/** What a read gives back: the words of both programs, and what each says of its run — refused, or the notes it found no cut for. */
export interface TaaWords {
  words: Uint32Array | null
  said: string[]
  error: string | null
}

/** The pipeline of `kind` for the engine's last dispatch of it, or why there is none. */
function pipelineOf(kind: TaaKind): { dispatch: TaaDispatch; made: Made } | string {
  const dispatch = taaDispatches[kind]
  const held = made[kind]
  if (!dispatch) return 'the engine dispatched none'
  if (!held || held.from !== dispatch.pipeline) return 'not made yet'
  if ('refused' in held) return held.refused
  return { dispatch, made: held }
}

/** Reads the display pixel `pixel` of a canvas `canvas` (its size), from what the image left, in one submit after its work,
 *  uncounted: encoded and submitted before it returns, ahead of the next frame, its words landing after. */
export async function readTaa(
  io: { gpu: BenchGpu; device: GPUDevice },
  pixel: readonly number[],
  canvas: readonly number[],
): Promise<TaaWords> {
  const { device } = io
  const said: string[] = []
  const usage = GPUBufferUsage
  const out = device.createBuffer({
    size: BYTES,
    usage: usage.STORAGE | usage.COPY_SRC | usage.COPY_DST,
  })
  const staging = device.createBuffer({ size: BYTES, usage: usage.COPY_DST | usage.MAP_READ })
  const ask = device.createBuffer({ size: 16, usage: usage.UNIFORM | usage.COPY_DST })
  let scope!: Promise<GPUError | null>
  io.gpu.quiet(() => {
    device.pushErrorScope('validation')
    device.queue.writeBuffer(out, 0, new Uint32Array(BYTES / 4))
    device.queue.writeBuffer(ask, 0, new Uint32Array([pixel[0], pixel[1], canvas[0], canvas[1]]))
    const encoder = device.createCommandEncoder({ label: LABEL })
    const pass = encoder.beginComputePass({ label: LABEL })
    for (const kind of TAA_KINDS) {
      const found = pipelineOf(kind)
      if (typeof found === 'string') {
        said.push(`the ${kind === 'update' ? 'history update' : 'shading rejection'}: ${found}`)
        continue
      }
      if (found.made.missing.length)
        said.push(`the ${kind}'s notes found no cut ${found.made.missing.join(', ')}`)
      const own = device.createBindGroup({
        label: LABEL,
        layout: found.made.own,
        entries: [
          { binding: 0, resource: { buffer: ask } },
          { binding: 1, resource: { buffer: out } },
        ],
      })
      pass.setPipeline(found.made.pipeline)
      pass.setBindGroup(0, found.dispatch.groups[0]!)
      pass.setBindGroup(OWN_GROUP, own)
      pass.dispatchWorkgroups(1)
    }
    pass.end()
    encoder.copyBufferToBuffer(out, 0, staging, 0, BYTES)
    device.queue.submit([encoder.finish()])
    scope = device.popErrorScope()
  })
  const error = await scope
  await staging.mapAsync(GPUMapMode.READ)
  const words = new Uint32Array(staging.getMappedRange().slice(0))
  for (const buffer of [out, staging, ask]) buffer.destroy()
  return { words, said, error: error ? error.message.slice(0, 400) : null }
}
