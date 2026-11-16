import {
  CUT_RULES,
  type CutField,
  type CutOptions,
} from '../../../../../sdk-core/src/contracts/cutOptions.ts'
import { readSetting } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { storageBufferCap } from '../../../session/memory/pools.ts'
import { PAGE_INFO_STRIDE } from '../../../visibility/types.ts'

/**
 * THE CAPS OF THE CUT'S LISTS, read from their settings (`cutMaxNodes`, `cutMaxCandidateClusters`,
 * `cutMaxVisibleClusters`, `../../../../../sdk-core/src/contracts/cutOptions.ts`): what the cut's
 * flags are laid out for (`../flagSections.ts`) and what its kernels hold each list to
 * (`../shader/levelWgsl.ts`). The frame reads them at each image and hands them to the cut, which
 * makes its lists again between two frames when they change (`../queueGrowth.ts`).
 */

/** The nodes the reference's node batch holds — a workgroup of 64 threads, four a node — and the
 *  clusters its cluster batch holds: what its node and candidate caps are rounded down to. */
const NODE_BATCH = 16,
  CLUSTER_BATCH = 64

/** What the cut's lists hold at most: the nodes one pass opens, the candidate clusters and the
 *  clusters drawn, both passes' — each pass's peak read against them (`listFeedback.ts`). */
export type CutListCaps = { nodes: number; candidates: number; visible: number }

/** The setting that raises each list's cap, and the batch the cap rounds down to — 1 for none: the
 *  one table of the lists' settings (`cutListCaps`, the overflows `listFeedback.ts` says). */
export const LIST_SETTINGS = {
  nodes: { field: 'cutMaxNodes', batch: NODE_BATCH },
  candidates: { field: 'cutMaxCandidateClusters', batch: CLUSTER_BATCH },
  visible: { field: 'cutMaxVisibleClusters', batch: 1 },
} as const satisfies Record<keyof CutListCaps, { field: CutField; batch: number }>

/** The cap of `list` that `options` name, read by its one resolver — its default when absent —,
 *  rounded down to its batch as the reference rounds it: a setting at most 2³¹ − 1 keeps the
 *  bitwise rounding exact. */
const capOf = (options: CutOptions, list: keyof CutListCaps) =>
  readSetting(CUT_RULES, options, LIST_SETTINGS[list].field) & -LIST_SETTINGS[list].batch

/** The caps each settings object named at its last read (`cutListCaps`). */
const standing = new WeakMap<CutOptions, CutListCaps>()

/**
 * The caps `options` name (`capOf`), as they stand: one object for `options` while its three caps
 * stand, a new one from the first read after one moved. The frame reads them at each image (the
 * cut's lists, `GpuSelection.holdLists`; the shadows' casters, `pagedShadowProject.ts`) and every reader
 * reads the same object; none writes into it, so a reader that keeps one keeps what it read.
 */
export function cutListCaps(options: CutOptions = {}): CutListCaps {
  const nodes = capOf(options, 'nodes'),
    candidates = capOf(options, 'candidates'),
    visible = capOf(options, 'visible')
  const held = standing.get(options)
  if (held?.nodes === nodes && held.candidates === candidates && held.visible === visible)
    return held
  const caps = { nodes, candidates, visible }
  standing.set(options, caps)
  return caps
}

/** The caps each set of caps was last held to on a device that bounds them (`limitedCaps`). */
const limitedOf = new WeakMap<CutListCaps, CutListCaps>()

/** `caps` held to what one storage binding of the device holds: the clusters drawn are a record each
 *  in the decoded clusters, the widest table the list's room sizes (`PAGE_INFO_STRIDE` bytes
 *  a record, the list's own rows and the bins' instances being narrower). The one place the device
 *  bounds the list, so that its growth, its readback warnings and its refusals all speak of the
 *  same number. `caps` itself where the device holds them whole; else one object for `caps` while
 *  the bound stands. */
export function limitedCaps(
  caps: CutListCaps,
  limits: Parameters<typeof storageBufferCap>[0],
): CutListCaps {
  const visible = clamp(Math.floor(storageBufferCap(limits) / PAGE_INFO_STRIDE), 1, caps.visible)
  if (visible === caps.visible) return caps
  const held = limitedOf.get(caps)
  if (held?.visible === visible) return held
  const limited = { ...caps, visible }
  limitedOf.set(caps, limited)
  return limited
}

/** Whether two sets of caps are the same. */
export const sameListCaps = (a: CutListCaps, b: CutListCaps) =>
  a.nodes === b.nodes && a.candidates === b.candidates && a.visible === b.visible
