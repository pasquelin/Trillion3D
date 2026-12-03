// The GPU's side of the van's pose (`vanPose.ts`, #1598): what a frame left on the device for one
// root, read back once its work is queued — the roots' double worlds and the cut's worlds table
// (a), the global field's records of the root's placements (b) and the probe of the field and
// the imprints along its face (c, d: `vanPoseProbe.ts`). Nothing is written to the engine's
// resources; every call is encoded in one validation scope, its error said in the report, never
// raised, and uncounted (`CaptureGpu.quiet`).
import { fromF64Words } from '../../../packages/math/src/float/bits.ts'
import { alignUp } from '../../../packages/math/src/scalar/integers.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { CaptureGpu } from './captureGpu.ts'
import {
  encodeProbe,
  PROBE_BYTES,
  PROBE_LABEL,
  PROBE_OFFSETS,
  probeOf,
  type Engine,
  type Probe,
  type ProbeLine,
} from './vanPoseProbe.ts'

/** A root's sixteen doubles in the roots' double worlds, two words each (`ROOT_WORLD_WORDS`). */
const ROOT_BYTES = 128

/** What a read asks of the device: the root's rank, its records in the field, the cut's worlds
 *  table, and the probe's line. */
export interface GpuAsk extends ProbeLine {
  rank: number
  records: readonly number[]
  worlds: GPUTexture | undefined
}

/** `count` doubles, each its high word then its low word (`f64WordsInto`). */
export const doublesOf = (words: Uint32Array, count: number) =>
  Array.from({ length: count }, (_, k) => fromF64Words(words[2 * k], words[2 * k + 1]))

/** A bounds record at byte `at` (`writeBounds`): its centre, centimetres — high part plus low
 *  part —, its box's half-extent and its flags. */
export function boundsOf(bytes: ArrayBuffer, at: number) {
  const f = new Float32Array(bytes, at, 12),
    u = new Uint32Array(bytes, at, 12)
  return {
    centre: [0, 1, 2].map((k) => f[k] + f[4 + k]),
    half: [f[8], f[9], f[10]],
    flags: u[11],
  }
}

/** A data record at byte `at` (`writeObjectRecord`): the centre of its volume in the world,
 *  centimetres — the volume to world transform's translation off the high part —, its instance,
 *  the one the object grid names, and its asset. */
export function dataOf(bytes: ArrayBuffer, at: number) {
  const f = new Float32Array(bytes, at, 40),
    u = new Uint32Array(bytes, at, 40)
  return {
    volumeCentre: [0, 1, 2].map((r) => f[27 + 4 * r] + f[r]),
    instance: u[23],
    asset: u[39],
  }
}

/** The records' buffers of the field's scene, none before its first image. */
function objectBuffers(rt: WebgpuPagesRuntime) {
  try {
    const entries = rt.distanceFields!.scene.meshes.bindEntries(0)
    const buffer = (k: number) => (entries[k].resource as GPUBufferBinding).buffer
    return { bounds: buffer(1), data: buffer(2) }
  } catch {
    return null
  }
}

/** Reads `ask` back from what the frame left on the device, in one submit after the frame's
 *  work. */
export async function readPoseGpu(
  io: { gpu: CaptureGpu; device: GPUDevice },
  engine: Engine,
  rt: WebgpuPagesRuntime,
  probe: Probe,
  ask: GpuAsk,
) {
  const { device } = io
  const { OBJECT_BOUNDS_STRIDE, OBJECT_DATA_STRIDE } = engine.layout
  const boundsBytes = OBJECT_BOUNDS_STRIDE * 16,
    dataBytes = OBJECT_DATA_STRIDE * 16
  // Each read at its own 256 bytes of one staging buffer, the place a texture's copy asks.
  let size = 0
  const take = (bytes: number) => {
    const at = size
    size = alignUp(at + bytes, 256)
    return at
  }
  const roots = rt.rootWorlds?.worlds
  const rootAt = roots && (ask.rank + 1) * ROOT_BYTES <= roots.size ? take(ROOT_BYTES) : -1
  const tableAt = ask.worlds ? take(512) : -1
  const objects = objectBuffers(rt)
  const recordAt = objects ? ask.records.map(() => take(boundsBytes + dataBytes)) : []
  const kernel = 'pipeline' in probe ? probe : null
  const probeAt = kernel ? take(PROBE_BYTES) : -1
  const staging = device.createBuffer({
    size: Math.max(size, 256),
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  })
  const made: GPUBuffer[] = [staging]
  let scope!: Promise<GPUError | null>
  io.gpu.quiet(() => {
    device.pushErrorScope('validation')
    const encoder = device.createCommandEncoder({ label: PROBE_LABEL })
    if (rootAt >= 0)
      encoder.copyBufferToBuffer(roots!, ask.rank * ROOT_BYTES, staging, rootAt, ROOT_BYTES)
    // The cut's record of the root (`WORLD_TABLE`): its four texels of matrix, its two of origin.
    if (tableAt >= 0) {
      const { WORLD_TABLE } = engine.table
      for (const [field, texels, at] of [
        ['Matrix', 4, 0],
        ['Origin', 2, 256],
      ] as const) {
        const origin = [0, 0, 0]
        engine.records.placeTexelAt(WORLD_TABLE, field, ask.rank * texels, origin)
        encoder.copyTextureToBuffer(
          { texture: ask.worlds!, origin },
          { buffer: staging, offset: tableAt + at, bytesPerRow: 256 },
          [texels, 1, 1],
        )
      }
    }
    ask.records.forEach((record, i) => {
      const at = recordAt[i]
      if (at === undefined) return
      const { bounds, data } = objects!
      encoder.copyBufferToBuffer(bounds, record * boundsBytes, staging, at, boundsBytes)
      encoder.copyBufferToBuffer(data, record * dataBytes, staging, at + boundsBytes, dataBytes)
    })
    if (kernel)
      appendAll(
        made,
        encodeProbe(engine, device, rt, kernel, ask, { encoder, staging, at: probeAt }),
      )
    device.queue.submit([encoder.finish()])
    scope = device.popErrorScope()
  })
  const error = await scope
  await staging.mapAsync(GPUMapMode.READ)
  const bytes = staging.getMappedRange().slice(0)
  for (const buffer of made) buffer.destroy()
  const words = (at: number, count: number) => new Uint32Array(bytes, at, count)
  return {
    error: error ? error.message.slice(0, 400) : null,
    rootWorld: rootAt >= 0 ? doublesOf(words(rootAt, 32), 16) : null,
    table:
      tableAt >= 0
        ? {
            matrix: Array.from(new Float32Array(bytes, tableAt, 16)),
            origin: doublesOf(words(tableAt + 256, 6), 3),
          }
        : null,
    records: ask.records.flatMap((record, i) => {
      const at = recordAt[i]
      return at === undefined
        ? []
        : [{ record, ...boundsOf(bytes, at), ...dataOf(bytes, at + boundsBytes) }]
    }),
    probe: kernel ? probeOf(bytes.slice(probeAt, probeAt + PROBE_BYTES), PROBE_OFFSETS) : null,
    refused: 'refused' in probe ? probe.refused : null,
  }
}
export type GpuPose = Awaited<ReturnType<typeof readPoseGpu>>
