/**
 * THE BYTES THE SHADOW PASSES' OWN STATE TAKES on a device, beside a set's pool: the marking's, the
 * page management's, the per-page dispatcher's, the projection's view, the invalidation's parameters
 * and the maps' side buffers (`engineVsmSideBytes`). The passes make their buffers at these sizes, and
 * the GPU memory plan funds a set by them (`../frame/vsmBeside.ts`) without loading a pass.
 */
import { uniformSlotBytes } from '../../../../session/memory/pools.ts'
import { VSM_COUNTERS } from '../constants.ts'
import { vsmFeedbackReadbackBytes } from '../feedbackReadback.ts'
import { VSM_PROJECTION_VIEW_BYTES } from '../projection/projectionView.ts'
import type { VsmResources } from '../resources.ts'

/** The clears' indirect arguments in their empty form: 16 tile groups a page, no page, 1, and a word of padding. */
export const VSM_CLEAR_ARGS_EMPTY = [16, 0, 1, 0] as const

/** Byte size of `VsmMarkingParams`. */
export const VSM_MARKING_PARAMS_BYTES = 240

export const VSM_PER_PAGE_BIN_COUNT = 4

const DISPATCHERS = 2
/** The per-page dispatch slots: all then directional-only bins (`resetPageTables`). */
export const PER_PAGE_SLOTS = DISPATCHERS * VSM_PER_PAGE_BIN_COUNT
/** @internal Bytes a marking holds on a device of `limits`: its parameters and its per-page dispatch slots,
 *  the device's `uniformStride` apart (`createVsmMarking`). */
export const vsmMarkingBytes = (limits: { minUniformBufferOffsetAlignment?: number }) =>
  VSM_MARKING_PARAMS_BYTES + uniformSlotBytes(limits, PER_PAGE_SLOTS)

/** The bin sets a dispatcher replays: the `all` bins, and with `directional` the directional-only ones. */
export const binSets = (directional: boolean) => (directional ? 2 : 1)

/** Bytes a dispatcher holds on a device of `limits`: its slots, the device's `uniformStride` apart. */
const vsmPerPageDispatcherBytes = (
  limits: Parameters<typeof uniformSlotBytes>[0],
  directional = false,
) => uniformSlotBytes(limits, binSets(directional) * VSM_PER_PAGE_BIN_COUNT)

export const SLOT_COUNT = 4
/** Cleared indirect arguments: two 4-word sets (`VSM_CLEAR_ARGS_EMPTY`): the clears' (then the merge's),
 *  and the edge bounds' build's (`VSM_EDGE_ARGS_WORD`). */
export const ARGS_INIT = new Uint32Array([...VSM_CLEAR_ARGS_EMPTY, ...VSM_CLEAR_ARGS_EMPTY])
export const ARGS_INIT_BYTES = ARGS_INIT.byteLength

/** Bytes a set's page management context holds on a device of `limits`: its parameter slots, its
 *  per-page dispatch slots — both the device's `uniformStride` apart, as `context` lays them — and
 *  its cleared indirect arguments. */
export const vsmPmContextBytes = (
  limits: { minUniformBufferOffsetAlignment?: number },
  directional = false,
) =>
  uniformSlotBytes(limits, SLOT_COUNT) +
  vsmPerPageDispatcherBytes(limits, directional) +
  ARGS_INIT_BYTES

/** Bytes the projection of `res` still asks — its view uniform, where it holds none —; of a set not
 *  made yet, all of it. */
export const vsmProjectionBytesToMake = (res: VsmResources | undefined) =>
  res?.projection?.uniform ? 0 : VSM_PROJECTION_VIEW_BYTES

/** Bytes of the stale's parameters (`VsmCastParams`). */
export const VSM_CAST_PARAMS_BYTES = 16

/** Light slots the marking's ids first hold, and the suns' ids. */
export const LIGHT_SLOTS = 256,
  DIRECTIONAL_IDS_BYTES = 4 * 64
/** Copies of the page counters read back at once (`vsmFrameEnd.ts`). */
export const STATS_READBACKS = 3
/** Bytes the maps hold beside their set (`vsmResourceBytes`) and the frame's lists on a device of
 *  `limits`: the marking, the light and sun ids, the feedback and the counters' readbacks. */
export const engineVsmSideBytes = (limits: GPUSupportedLimits) =>
  vsmMarkingBytes(limits) +
  4 * LIGHT_SLOTS +
  DIRECTIONAL_IDS_BYTES +
  vsmFeedbackReadbackBytes() +
  STATS_READBACKS * VSM_COUNTERS * 4
