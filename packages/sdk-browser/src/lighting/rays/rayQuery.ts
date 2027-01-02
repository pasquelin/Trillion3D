import { alignUp, halfLoadSlots } from '../../../../math/src/scalar/integers.ts'
import { sizedBuffer } from '../../gpu/core/sizedBuffer.ts'
import { bufferRangeTarget } from '../../geometry/dag/runWrites.ts'
import { grownByCopy } from '../../gpu/core/tableGrowth.ts'
import { RAY_HIT } from './rayRecord.ts'
import { RECORD_WORDS } from './recordWords.ts'
import { DEFORM_SLOT_WORDS, RAY_PARAMS } from './deformIndexWgsl.ts'
import {
  createRayGroups,
  encodeRayPass,
  RAY_QUERY_PASS,
  rayKernelsCompiled,
  type RayBatch,
} from './rayQueryPass.ts'
import type { RaySources } from './raySources.ts'
import { depthLayerUnits, MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

/** Where a batch lies in the query's buffer, in words: the records first, kept from batch to batch,
 *  the rays and their filters, the hits, then the deformation index. */
function queryLayout({ records, rows, entryCount }: RaySources, batch: RayBatch) {
  const rayWord = records.words.count * RECORD_WORDS,
    hitWord = rayWord + batch.words.length,
    hashWord = alignUp(hitWord + batch.rays * RAY_HIT.words, DEFORM_SLOT_WORDS),
    slots = Math.max(32, halfLoadSlots(rows + entryCount))
  return {
    rayWord,
    hitWord,
    hashWord,
    slots,
    words: hashWord + DEFORM_SLOT_WORDS * slots,
  }
}
type QueryLayout = ReturnType<typeof queryLayout>

/**
 * THE RAY QUERY ON ONE DEVICE: a batch of rays encoded in one compute pass — the deformation index
 * made from the rows and the spans (`deformIndexWgsl.ts`), then one dispatch of the trace
 * (`rayQueryWgsl.ts`) — over a buffer of its own: the records a ray decodes (`rayRecords.ts`), kept
 * and written as they move, then what the batch brings. The trace reads the cut's nodes, frame
 * words, worlds and placement tree in their record tables, where the culling reads them, and binds
 * three storage buffers whatever the world's size: nothing of the cut's is copied. Nothing waits:
 * `encode` answers where the hits lie for the caller's copy; `compiled` says whether the kernels
 * are made yet.
 */
export function createRayQuery(device: GPUDevice) {
  const paramWords = new Uint32Array(RAY_PARAMS.words),
    groups = createRayGroups()
  let query: GPUBuffer | undefined, params: GPUBuffer | undefined
  /** The records' bytes the query's buffer holds. */
  let held = 0
  /** The parameters, one uniform both kernels read. */
  const paramsOf = () =>
    (params ??= uniformBuffer(device, RAY_QUERY_PASS, alignUp(RAY_PARAMS.words * 4, 16)))
  return {
    /** Whether both kernels are compiled: when not, their compile is started and `then` is called
     *  once it lands — `failed`, with the device's reason, if it refuses it. */
    compiled: (then: () => void, failed: (reason: unknown) => void) =>
      rayKernelsCompiled(device, then, failed),
    /** Encodes `batch` into `encoder` over `sources`; returns where its hits lie in `buffer`. */
    encode(encoder: GPUCommandEncoder, sources: RaySources, batch: RayBatch) {
      const rebuilt = sources.records.sync(sources.tables)
      const at = queryLayout(sources, batch)
      // The records it held are copied into a buffer made anew.
      const before = query
      const buffer = (query = sizedBuffer(
        device,
        query,
        at.words * 4,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
        RAY_QUERY_PASS,
      ))
      const kept = rebuilt ? 0 : held
      held = at.rayWord * 4
      keepRecords(device, before, buffer, kept, held)
      const changed = sources.records.takeDirty()
      sources.records.words.send(bufferRangeTarget(device, buffer), rebuilt ? undefined : changed)
      device.queue.writeBuffer(buffer, at.rayWord * 4, batch.words)
      writeParams(paramWords, sources, batch, at)
      device.queue.writeBuffer(paramsOf(), 0, paramWords)
      encoder.clearBuffer(buffer, at.hashWord * 4, at.slots * DEFORM_SLOT_WORDS * 4)
      encodeRayPass(device, encoder, sources, {
        buffer,
        params: paramsOf(),
        rays: batch.rays,
        groups,
      })
      return { buffer, offset: at.hitWord * 4, bytes: batch.rays * RAY_HIT.words * 4 }
    },
    dispose() {
      params?.destroy()
      query?.destroy()
    },
  }
}
export type RayQuery = ReturnType<typeof createRayQuery>

/** The first `kept` bytes of `buffer`, its records', as `before` held them where it replaced it, and
 *  the records it holds from now on, up to `held` bytes, zero: those of slots the cut took. */
function keepRecords(
  device: GPUDevice,
  before: GPUBuffer | undefined,
  buffer: GPUBuffer,
  kept: number,
  held: number,
) {
  const copied = before && before !== buffer && kept > 0,
    cleared = before === buffer && kept > 0 && kept < held
  if (copied || cleared)
    grownByCopy(
      device,
      [],
      (encoder) =>
        copied
          ? encoder.copyBufferToBuffer(before, 0, buffer, 0, kept)
          : encoder.clearBuffer(buffer, kept, held - kept),
      `${RAY_QUERY_PASS} growth`,
    )
}

/** The uniform of a batch (`RAY_PARAMS`): the most a hit is lifted by, its cluster's own layer and its
 *  placement's summed and capped as the decode sums them, from the records as they were just written;
 *  the members of the tree drawn whatever the view, as its list was last written. */
function writeParams(
  words: Uint32Array,
  { tables, rows, entryCount, records, placedLayer }: RaySources,
  { rays, filterWord }: RayBatch,
  at: QueryLayout,
) {
  const P = RAY_PARAMS.at
  words[P.rays] = rays
  words[P.rayWord] = at.rayWord
  words[P.hitWord] = at.hitWord
  words[P.filterWord] = at.rayWord + filterWord
  words[P.recordWord] = 0
  words[P.hashWord] = at.hashWord
  words[P.hashMask] = at.slots - 1
  words[P.rows] = rows
  words[P.entries] = entryCount
  words[P.treeRoot] = tables.treeRoot
  words[P.placements] = tables.placements
  // As the tree's list was last written: none without a tree.
  words[P.always] = tables.always
  words[P.liftUnits] = Math.min(
    records.deepestUnits + depthLayerUnits(placedLayer),
    depthLayerUnits(MAX_DEPTH_LAYER),
  )
}
