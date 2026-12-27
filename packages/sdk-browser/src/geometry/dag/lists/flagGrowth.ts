import { admitBeside } from '../cut/cutBuffers.ts'
import { createFlagTable } from '../cut/cutTables.ts'
import type { FlagShape } from '../flagSections.ts'
import { rebindCut } from '../recordsFollow.ts'
import type { DagResources } from '../resources.ts'
import { validated } from '../../../gpu/core/errorScope.ts'
import { pendingMade } from '../../../gpu/core/tableGrowth.ts'
import { spliceAll } from '../../../../../math/src/sequence/lists.ts'

/**
 * Makes the cut a `flags` of `shape` beside the one it cuts on, within the cut's share beside the
 * `aside` bytes the growth made so far (`admitBeside`) and under an out-of-memory scope
 * (`createFlagTable`): its commit puts it in place, makes the bind groups again and retires the old
 * table. A device that refuses keeps the old `flags` whole and gives none: the lists keep the caps
 * they hold. One layout and one text whatever the shape: nothing compiles again.
 */
export async function makeDagFlags(resources: DagResources, shape: FlagShape, aside: number) {
  const { device, cutTables } = resources,
    old = cutTables.flags
  // What the flags replace leaves the share: the new table is made within what remains, beside
  // what it made so far (`admitBeside`).
  const admission = admitBeside<GPUTexture>(resources, old.bytes, aside)
  const make = (descriptor: GPUTextureDescriptor, bytes: number) =>
    admission.admit({ label: descriptor.label, bytes }, () => device.createTexture(descriptor))
  // A creation the device throws on is a refusal too.
  const flags = await validated(
    device,
    () => createFlagTable(device, shape, make),
    'out-of-memory',
  ).catch(() => undefined)
  const { made } = admission
  const growth = pendingMade(
    device,
    made.map(({ resource }) => resource),
    flags?.bytes ?? 0,
    () => {
      const grown = flags!
      const at = resources.textures.findIndex(({ texture }) => texture === old.texture)
      spliceAll(
        resources.textures,
        at,
        1,
        made.map(({ resource, bytes }) => ({ texture: resource, bytes })),
      )
      cutTables.flags = grown
      resources.flagShape = shape
      resources.group.flags = grown.view
      rebindCut(resources)
      return [old.texture]
    },
  )
  // Refused: nothing made outlives this call, nor counts beside the cut's tables.
  if (flags) return growth
  growth.destroy()
  admission.release()
  return undefined
}
