import {
  holdMarkStore,
  writeMarkSettings,
  type MarkStore,
} from '../../../../../sdk-core/src/modules/marks/ring/markStore.ts'
import type { WorldSettings } from '../../../session/world/settings.ts'

/** The settings the vehicles lay their marks by, which the world follows into its marks. */
const LAID_BY = ['marksCapacity', 'marksSegmentLength', 'marksTurnAngle'] as const

/**
 * A world's marks (`store`, its gate) bound to it: found by its scene — a vehicle's step finds them
 * from its body (`markStoreOf`) —, its nodes born on its clock (`clock`, the world's time in its
 * slot) and laid by its settings, written again whenever one of those the vehicles read changes
 * (`writeMarkSettings`: a new capacity lets the marks go). The settings the frame reads, it reads
 * itself (`readMarksSetting`).
 */
export function followWorldMarks(
  store: MarkStore,
  scene: object,
  settings: WorldSettings,
  clock: Float64Array,
) {
  store.clock = clock
  holdMarkStore(scene, store)
  const write = () =>
    writeMarkSettings(
      store,
      settings.get('marksCapacity'),
      settings.get('marksSegmentLength'),
      settings.get('marksTurnAngle'),
    )
  write()
  for (const name of LAID_BY) settings.watch(name, write)
}
