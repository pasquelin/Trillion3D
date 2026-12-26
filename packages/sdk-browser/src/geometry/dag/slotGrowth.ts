import { validated } from '../../gpu/core/errorScope.ts'
import { grownByCopy, pendingMade, type PendingGrowth } from '../../gpu/core/tableGrowth.ts'
import { runInSlices } from '../../frame/scheduling.ts'
import { spliceAll } from '../../../../math/src/sequence/lists.ts'
import { cameraCutBuffers, makeDagBuffer, pastBinding } from './bufferTable.ts'
import { admitBeside } from './cut/cutBuffers.ts'
import { CLUSTER_INFO_BYTES } from './info/clusterInfoLayout.ts'
import { CLUSTER_WORDS, COLD_WORDS, coldBase } from './layout.ts'
import { dagFlagShape, sameFlagShape } from './flagSections.ts'
import { makeDagFlags } from './lists/flagGrowth.ts'
import { makeCutBuffers } from './lists/listGrowth.ts'
import { addSlots, withSlots } from './pack/packSlots.ts'
import { rebindCut } from './recordsFollow.ts'
import type { DagResources } from './resources.ts'
import type { DagRuntimeState } from './runtime/runtimeState.ts'
import { DAG_NODE_FLOATS, type PackedDag } from './types.ts'

/**
 * MORE SLOTS FOR THE WORLD'S HLOD ACTORS, IN THE CUT THAT DRAWS (`pack/packSlots.ts`): its tables of
 * nodes, records, cold words and cluster records are made wider beside the ones it cuts on, and put
 * in place at a frame's entry (`queueGrowth.ts`). Nothing the cut holds moves — no page, no rank, no
 * record, no actor in its slot — and no reader starts again.
 *
 * What the tables hold is copied a piece at a time between the frames (`runInSlices`), on the host as
 * on the device; what is written meanwhile goes to both tables, or is noted and copied as they are put
 * in place. The frame that does so pays what was written while they were made, whatever the world
 * holds and whatever is resident.
 */

/** Words of a host table one step copies. */
const STEP_WORDS = 1 << 17

/** The packing's tables that hold a slot's words, and the words of a record of each. */
const TABLES = [
  { table: 'nodes', words: 'nodes', each: DAG_NODE_FLOATS },
  { table: 'clusters', words: 'clusters', each: CLUSTER_WORDS },
  { table: 'cold', words: 'coldWords', each: 1 },
] as const

/** The host's words of a table made `length` long beside those in place: copied in steps, `wrote`
 *  told the bytes written there meanwhile, which `put` copies again. */
function wider(packed: PackedDag, words: (typeof TABLES)[number]['words'], length: number) {
  const old = packed[words],
    made = new Float32Array(length),
    written: number[] = []
  return {
    *steps() {
      for (let at = 0; at < old.length; at += STEP_WORDS) {
        made.set(old.subarray(at, at + STEP_WORDS), at)
        yield
      }
    },
    wrote: (offset: number, size: number) => void written.push(offset / 4, (offset + size) / 4),
    put() {
      for (let k = 0; k < written.length; k += 2)
        made.set(old.subarray(written[k], written[k + 1]), written[k])
      packed[words] = made
    },
  }
}

/** The three tables made for `lengths` words beside the cut's, within its share beside `aside`
 *  bytes; none where the device or the share refuses one. */
async function makeTables(resources: DagResources, lengths: number[], aside: number) {
  const { device, cutTables, packed } = resources,
    admission = admitBeside<GPUTexture>(
      resources,
      TABLES.reduce((sum, { table }) => sum + cutTables[table].bytes, 0),
      aside,
    ),
    made: { host: ReturnType<typeof wider>; gpu: ReturnType<typeof cutTables.cold.beside> }[] = []
  const make = (descriptor: GPUTextureDescriptor, bytes: number) =>
    admission.admit({ label: descriptor.label, bytes }, () => device.createTexture(descriptor))
  const all = await validated(
    device,
    () => {
      TABLES.forEach(({ table, words, each }, k) => {
        const host = wider(packed, words, lengths[k])
        made.push({ host, gpu: cutTables[table].beside(lengths[k] / each, make, host.wrote) })
      })
      return true
    },
    'out-of-memory',
  ).catch(() => undefined)
  const textures = admission.made
  const growth = {
    bytes: textures.reduce((sum, { bytes }) => sum + bytes, 0),
    *steps() {
      for (const { host, gpu } of made) {
        yield* host.steps()
        yield* gpu.steps()
      }
    },
    /** Every table put in place; the textures replaced. */
    put() {
      return made.map(({ host, gpu }, k) => {
        host.put()
        const old = gpu.put(),
          at = resources.textures.findIndex(({ texture }) => texture === old)
        spliceAll(resources.textures, at, 1, [
          { texture: textures[k].resource, bytes: textures[k].bytes },
        ])
        return old
      })
    },
    destroy() {
      for (const { gpu } of made) gpu.drop()
      for (const { resource } of textures) resource.destroy()
    },
  }
  if (all) return growth
  growth.destroy()
  admission.release()
  return undefined
}

/** Bytes of a buffer one step copies. */
const STEP_BYTES = 1 << 23

/** The first bytes of `into` copied from `old`, all it holds. */
function* bufferSteps(device: GPUDevice, old: GPUBuffer, into: GPUBuffer) {
  for (let at = 0; at < old.size; at += STEP_BYTES) {
    grownByCopy(
      device,
      [],
      (encoder) =>
        encoder.copyBufferToBuffer(old, at, into, at, Math.min(STEP_BYTES, old.size - at)),
      `${old.label} growth`,
    )
    yield
  }
}

/** The cluster records and their edges made `rows` large beside the cut's, within its share beside
 *  `aside` bytes. The host's records written meanwhile are noted (`DagResources.infoWritten`); the
 *  edges, the device's own, are copied whole as they go in place, one word a record. */
async function makeRecords(
  resources: DagResources,
  rows: Pick<ReturnType<typeof cameraCutBuffers>['rows'], 'info' | 'edges'>,
  aside: number,
) {
  const { device, info, edges } = resources,
    written: number[] = []
  let made: { info: GPUBuffer; edges: GPUBuffer } | undefined
  const growth = await makeCutBuffers(resources, {
    replaced: [info, edges],
    aside,
    create: (make) =>
      (made = { info: makeDagBuffer(make, rows.info), edges: makeDagBuffer(make, rows.edges) }),
    adopt(grown) {
      grownByCopy(
        device,
        [],
        (encoder) => {
          for (let k = 0; k < written.length; k += 2) {
            const at = written[k] * CLUSTER_INFO_BYTES
            encoder.copyBufferToBuffer(
              info,
              at,
              grown.info,
              at,
              written[k + 1] * CLUSTER_INFO_BYTES,
            )
          }
          encoder.copyBufferToBuffer(edges, 0, grown.edges, 0, edges.size)
        },
        `${info.label} growth`,
      )
      resources.infoWritten = undefined
      Object.assign(resources, grown)
      Object.assign(resources.group, grown)
    },
  })
  if (!growth) return undefined
  resources.infoWritten = (first, count) => void written.push(first, count)
  return {
    ...growth,
    steps: () => bufferSteps(device, info, made!.info),
    destroy() {
      resources.infoWritten = undefined
      growth.destroy()
    },
  }
}

/** The tables `count` slots more ask, empty, beside the `aside` bytes the growth made so far, and
 *  `drop`, which frees them; none, and nothing left, where the device or the cut's share refuses one. */
async function makeParts(resources: DagResources, count: number, aside: number) {
  const { packed, device, cutTables } = resources,
    sizes = withSlots(packed, count),
    { rows } = cameraCutBuffers({ ...packed, infoCount: sizes.infos })
  if (pastBinding(device.limits, { info: rows.info, edges: rows.edges })) return undefined
  const records = await makeRecords(resources, rows, aside)
  if (!records) return undefined
  const lengths = [
    sizes.nodes * DAG_NODE_FLOATS,
    sizes.records * CLUSTER_WORDS,
    coldBase(packed.pageCount) + sizes.records * COLD_WORDS,
  ]
  // What is made is freed whole where a part is refused or fails.
  const made: Pick<PendingGrowth, 'bytes' | 'destroy'>[] = [records]
  const drop = () => {
    for (const growth of made) {
      growth.destroy()
      resources.beside.bytes -= growth.bytes
    }
    return undefined
  }
  let beside = aside + records.bytes - resources.info.size - resources.edges.size
  const tables = await makeTables(resources, lengths, beside)
  if (!tables) return drop()
  made.push(tables)
  beside += tables.bytes - TABLES.reduce((sum, { table }) => sum + cutTables[table].bytes, 0)
  // The cut lists the pages of the slots: its flags hold them before a slot is taken.
  const shape = dagFlagShape(packed, resources.listCaps, count),
    listed = !sameFlagShape(shape, resources.flagShape),
    flags = listed ? await makeDagFlags(resources, shape, beside) : undefined
  if (listed && !flags) return drop()
  if (flags) made.push(flags)
  return { records, tables, flags, made, drop }
}

/**
 * The cut's tables made for `count` slots more, beside the `aside` bytes its growth made so far:
 * filled between the frames, put in place by `commit`, the slots then the packing's (`addSlots`) and
 * told to the seats (`DagRuntimeState.slots`). None where the device or the cut's share refuses them:
 * the cut keeps its tables whole.
 */
async function makeSlots(
  resources: DagResources,
  state: DagRuntimeState,
  count: number,
  aside: number,
): Promise<PendingGrowth | undefined> {
  const { packed, device, cutTables } = resources,
    parts = await makeParts(resources, count, aside)
  if (!parts) return undefined
  const { records, tables, flags, made, drop } = parts
  const steps = (function* () {
    for (const part of [records.steps(), tables.steps()])
      for (; !state.disposed && !part.next().done;) yield
  })()
  try {
    await runInSlices(steps)
  } catch (error) {
    drop()
    throw error
  }
  const adopted = pendingMade(device, [], 0, () => {
    const old = tables.put()
    for (const { table } of TABLES) resources.group[table] = cutTables[table].view
    rebindCut(resources)
    addSlots(packed, count)
    state.slots!.grown()
    return old
  })
  return {
    bytes: made.reduce((sum, { bytes }) => sum + bytes, 0),
    commit() {
      records.commit()
      flags?.commit()
      adopted.commit()
      // Caps the lists took meanwhile (`holdListCaps`), whose flags these slots ask larger.
      const caps = resources.listCaps,
        laid = dagFlagShape(packed, caps)
      if (!sameFlagShape(laid, resources.flagShape)) state.reshape ??= { caps, shape: laid }
    },
    destroy() {
      for (const growth of made) growth.destroy()
    },
  }
}

/** The slots the `asked` owe, made as `makeSlots` makes them: a room for as many again, or less where
 *  the device or the cut's share refuses it (`SlotNeeds.more`); a refusal is told the seats, and
 *  said where none is made. */
export async function growSlots(
  resources: DagResources,
  state: DagRuntimeState,
  asked: number,
  aside: number,
) {
  const slots = state.slots!
  for (const count of slots.more()) {
    if (state.disposed) return undefined
    let growth: PendingGrowth | undefined
    try {
      growth = await makeSlots(resources, state, count, aside)
    } finally {
      // Refused, or failed: not asked again at each image either way.
      if (!growth) slots.refuse(asked)
    }
    if (growth) return growth
  }
  resources.listNote?.(
    'The device or the cut’s share holds no more slots for the loaded cells’ HLOD actors: those without one wait, the coarser drawn',
    { asked, held: resources.packed.slots!.count },
  )
  return undefined
}
