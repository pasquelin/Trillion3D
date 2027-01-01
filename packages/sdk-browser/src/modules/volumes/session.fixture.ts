// A lit session holding the density volumes a test declares (`litSession`, the pass slots'
// own), their sparse volumes file read by a reader that never answers — so the volumes' code holds
// a view's state and the scene's part, and asks the file, without a pass to draw —, under a world's
// word on the module (`SlotGate`); and the volumes' family served by the test (`servedFamily`),
// the points its code is called at recorded. For the volumes' tests (`volumesArrival.test.ts`,
// `volumesModule.test.ts`).
import type { FileVolumes, SparseVolumesReader } from './file/sparseVolumeLoad.ts'
import { createSceneDensityVolumeStore } from '../../../../sdk-core/src/scene/densityVolume/store.ts'
import type { SceneDensityVolume } from '../../../../sdk-core/src/scene/densityVolume/contracts.ts'
import { litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { states } from './liveShadingState.ts'
import { createVolumesGate } from './world/gate.ts'

/** A volume of the scene's node 0, every other field its default. */
export const SMOKE: SceneDensityVolume = { id: 'smoke', source: 0 }

/** A reader that follows one cache's file, never another, read by `read`. */
export const followsOne = (
  read: () => Promise<FileVolumes>,
  forget: () => void = () => {},
): SparseVolumesReader => {
  const files = [{ cache: '', read: Object.assign(read, { forget() {} }) }]
  return {
    files: () => files,
    announced: () => true,
    revision: () => 1,
    follow() {},
    forget,
  }
}

/** A reader of the sparse volumes file that never answers: the reads asked, and the reads let go
 *  (`SparseVolumesReader.forget`). */
export function pendingReader() {
  let reads = 0,
    forgets = 0
  const reader = followsOne(
    () => (reads++, new Promise<never>(() => {})),
    () => void forgets++,
  )
  return { reader, reads: () => reads, forgets: () => forgets }
}

/** The lit session over a store that holds `volumes`, their file's reader and its world's gate,
 *  all of them the test's; `viewHeld`, whether the volumes' code holds a state for its main view. */
export function volumesSession(volumes: readonly SceneDensityVolume[] = [SMOKE]) {
  const store = createSceneDensityVolumeStore()
  for (const volume of volumes) store.add(volume)
  const file = pendingReader()
  const gate = createVolumesGate()
  const session = litSession({
    sceneDensityVolumes: store,
    sparseVolumesFile: file.reader,
    volumesGate: gate,
  })
  return {
    ...session,
    store,
    file,
    gate,
    viewHeld: () => states.has(viewKey(session.rt.gpu)),
  }
}

/** The volumes' code as its family loads it, each point the frame calls it at pushed onto `points`,
 *  in the order called. */
async function countedCode(points: string[]) {
  const { passSlot } = await import('./volumesCode.ts')
  const code: PassSlotCode = {
    ...passSlot,
    encode(rt, point, frame) {
      points.push(point)
      passSlot.encode!(rt, point, frame)
    },
  }
  return { passSlot: code }
}

/** The volumes' family served by the test (`servedFamily`): their code counted onto `points`, behind
 *  the test's gate, `refusals` loads refused first. */
export const servedVolumes = (points: string[], refusals = 0) =>
  servedFamily('volumes', () => countedCode(points), refusals)

/** The points one image calls the volumes' code at, in the frame's order. */
export const IMAGE_POINTS = ['preLight', 'underTransparents', 'overTransparents'] as const
