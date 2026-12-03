import { GUIDE_CORNER_FLOATS, GUIDE_INSTANCE_FLOATS, type GuidePacking } from './guidePack.ts'
import { budgetRefused, ledgerTentative } from '../../gpu/core/deviceLedger.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { grownBufferSize } from '../../gpu/core/sizedBuffer.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'

/** The bytes of a segment's instance and of a face's corner in a packing's vertex buffers. */
export const STRIDE = GUIDE_INSTANCE_FLOATS * 4,
  CORNER_STRIDE = GUIDE_CORNER_FLOATS * 4

/** A vertex buffer of `bytes` at least in place of `held`: `held` itself when it holds them, else
 *  one made at the engine's grown size held to the device's largest (`grownBufferSize`),
 *  tentatively on the device's ledger — refused, it throws and nothing is made (`ledgerTentative`). */
const madeFor = (device: GPUDevice, held: GPUBuffer | undefined, bytes: number, label: string) =>
  !bytes || (held && held.size >= bytes)
    ? held
    : ledgerTentative(device, () =>
        device.createBuffer({
          label,
          size: grownBufferSize(device, held?.size ?? 0, bytes),
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        }),
      )

/**
 * A packing's two vertex buffers, its instances and its faces' corners, each grown by the engine's
 * rule (`madeFor`), the two made before either outgrown one is retired: refused — by the memory
 * budget, or a packing past the device's largest buffer (`maxBufferSize`) —, neither changes.
 */
export function createVertexPair(device: GPUDevice, label: string) {
  let instances: GPUBuffer | undefined, corners: GPUBuffer | undefined
  /** Both buffers grown to hold `packed`; refused, it throws and neither changed. */
  const room = (packed: GuidePacking) => {
    const nextInstances = madeFor(device, instances, packed.count * STRIDE, label)
    let nextCorners: GPUBuffer | undefined
    try {
      nextCorners = madeFor(device, corners, packed.corners * CORNER_STRIDE, `${label} faces`)
    } catch (error) {
      if (nextInstances !== instances) nextInstances?.destroy()
      throw error
    }
    if (instances && nextInstances !== instances) retire(device, instances)
    if (corners && nextCorners !== corners) retire(device, corners)
    instances = nextInstances
    corners = nextCorners
  }
  return joined({
    /** Both grown to hold `packed`: the reason where they were not — no buffer of the device holds
     *  it, or the budget refused one —, neither changed. */
    grow(packed: GuidePacking) {
      const bytes = Math.max(packed.count * STRIDE, packed.corners * CORNER_STRIDE),
        largest = device.limits.maxBufferSize
      if (bytes > largest)
        return `the ${bytes} bytes of ${label} pass the device's largest buffer, ${largest}`
      try {
        room(packed)
      } catch (error) {
        if (!budgetRefused(error)) throw error
        return `the memory budget refused the ${error.requested} bytes of ${label}`
      }
      return undefined
    },
    get instances() {
      return instances!
    },
    get corners() {
      return corners!
    },
    /** The bytes both hold. */
    get bytes() {
      return (instances?.size ?? 0) + (corners?.size ?? 0)
    },
    drop() {
      instances?.destroy()
      corners?.destroy()
      instances = corners = undefined
    },
  })
}
