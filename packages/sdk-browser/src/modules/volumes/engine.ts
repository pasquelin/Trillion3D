// The heterogeneous volumes' door to the renderer: what it reads of them while their code may be
// absent — their row of the pass slots (`VOLUMES_SLOT`), whether a session draws them
// (`drawsVolumes`), and the read side the renderer's own programs bind, which stays theirs: the
// camera's beer map the translucent layers read, its stand-in and its shader text, the shadows the
// lit passes read and their shader text, and whether the lit passes hold that read. Their code —
// the passes, their programs, tables and per-view state — is the `volumes` family's
// (`./volumesCode.ts`), fetched by the first image that wants it.
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { volumesWanted } from './wanted.ts'

export { drawsVolumes } from './wanted.ts'
export { cameraStandIn, heterogeneousCameraOf } from './cameraMap.ts'
export { hvCameraReadWgsl } from './cameraReadWgsl.ts'
export { beerShadowReadWgsl } from './beerShadowReadWgsl.ts'
export { heterogeneousShadowBufferOf, volumeShadowsOn } from './volumeShadowRead.ts'

/** The volumes' row of the pass slots: their shadows drawn at the `preLight` point, the volumes laid
 *  over the lit image at `underTransparents` or `overTransparents` as their composition says, each
 *  image's choice their code's; a quiet view drawn again while a volume it placed plays on (the
 *  `heterogeneousVolumesPlaying` term, none while their code is absent: no volume is placed). They
 *  fill none of the lit program's resources — the shadows' buffer and the camera's map are
 *  published by the code and read by their readers, a stand-in where none is —, hold no history and
 *  publish no metric of their own. */
export const VOLUMES_SLOT: PassSlot = {
  family: 'volumes',
  points: ['preLight', 'underTransparents', 'overTransparents'],
  term: 'heterogeneousVolumesPlaying',
  wanted: volumesWanted,
}
