// THE CAMERA CUT'S READOUT MADE AGAIN (`makeDagList`) for the ranks its lists hold as the cut's
// demand moves them (`requestSize.ts`): a new readout made beside the old one within the cut's
// share, put in place and the old one retired by the one growth transaction
// (`../../../gpu/core/tableGrowth.ts`) at a frame's entry (`../queueGrowth.ts`).
import { validated } from '../../../gpu/core/errorScope.ts'
import { bytesOfBuffers, pendingBuffers } from '../../../gpu/core/tableGrowth.ts'
import { DAG_READBACK_SLOTS, stagedOutputBytes } from '../layout.ts'
import { pastBinding, readoutRow } from '../bufferTable.ts'
import { rebindCut } from '../recordsFollow.ts'
import { admitBeside } from '../cut/cutBuffers.ts'
import type { DagResources } from '../resources.ts'
import { createDagList } from './listCap.ts'
import { appendAll } from '../../../../../math/src/sequence/lists.ts'

/**
 * Makes the camera cut a readout of `listCap` ranks a list beside the one it cuts on: its commit
 * puts it in place, makes the bind groups that name it again and retires the old one. Made under an
 * out-of-memory scope, within one binding and, with the readback ring the new ranks ask, within the
 * cut's share beside the `aside` bytes its growth made so far: a device that cannot grant them
 * keeps the old readout whole and gives none, so the ranks stay — rather than end on an error of
 * the whole device. The pool's list, in the cold words' table (`../cut/cutTables.ts`), keeps its
 * own (`../layout.ts`).
 */
export async function makeDagList(resources: DagResources, listCap: number, aside = 0) {
  if (pastBinding(resources.device.limits, { out: readoutRow(listCap) })) return undefined
  // The readback ring's own growth — its slots take the new ranks when next taken — is kept aside,
  // its budget asked now (`../mainReadbacks.ts`).
  const ring = Math.max(
    0,
    DAG_READBACK_SLOTS * stagedOutputBytes(listCap) - resources.readbacks.bytes,
  )
  return makeCutBuffers(resources, {
    replaced: [resources.output],
    ring,
    aside,
    create: (make) => createDagList(make, listCap),
    adopt: (list) => {
      Object.assign(resources, list)
      resources.group.out = list.output
      rebindCut(resources)
      // The lists were the old readout's: the cut that wrote them is owed no copy.
      resources.owner.outOwner = 0
    },
  })
}

/**
 * THE ONE GROWTH TRANSACTION OF THE CUT'S BUFFERS: what `create` makes, through `make`, beside the
 * `replaced` buffers within the cut's share — each buffer noted in what the admission made, one past
 * the share never made, the growth refused by name (`pastShare`) — and under an out-of-memory
 * scope, the `ring` bytes its readbacks will ask and the `aside` bytes the growth made so far kept
 * aside, the ring's admitted now; its commit has `adopt` put it in place, the cut's buffer list
 * follow and `replaced` freed. None when the device or the share refuses: nothing made outlives the
 * call, the cut keeps what it holds whole.
 */
export async function makeCutBuffers<R>(
  resources: DagResources,
  grown: {
    replaced: readonly GPUBuffer[]
    ring?: number
    aside?: number
    create: (make: (descriptor: GPUBufferDescriptor) => GPUBuffer) => R
    adopt: (made: R) => void
  },
) {
  const { replaced, ring = 0, aside = 0 } = grown
  // What is replaced leaves the share: the new buffers are made within what remains.
  const admission = admitBeside<GPUBuffer>(resources, bytesOfBuffers(replaced), ring + aside)
  const make = (descriptor: GPUBufferDescriptor) =>
    admission.admit({ label: descriptor.label, bytes: descriptor.size }, () =>
      resources.device.createBuffer(descriptor),
    )
  // A creation the device throws on is a refusal too.
  const result = await validated(
    resources.device,
    () => {
      if (ring > 0) resources.admit(ring)
      return grown.create(make)
    },
    'out-of-memory',
  ).catch(() => undefined)
  const growth = cutGrowth(
    resources,
    admission.made.map(({ resource }) => resource),
    replaced,
    () => grown.adopt(result!),
  )
  // Refused: nothing made outlives this call, nor counts beside the cut's tables.
  if (result !== undefined) return growth
  growth.destroy()
  admission.release()
  return undefined
}

/**
 * The growth of the cut's buffers (`../../../gpu/core/tableGrowth.ts`): `made` replaces `replaced`, which
 * `adopt` puts in place; the cut's buffer list follows, and `replaced` is freed at commit.
 */
const cutGrowth = (
  resources: DagResources,
  made: readonly GPUBuffer[],
  replaced: readonly GPUBuffer[],
  adopt: () => void,
) =>
  pendingBuffers(resources.device, made, () => {
    adopt()
    appendAll(resources.buffers, made)
    for (const buffer of replaced) resources.buffers.splice(resources.buffers.indexOf(buffer), 1)
    return replaced
  })
