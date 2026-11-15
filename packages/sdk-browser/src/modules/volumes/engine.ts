// The heterogeneous volumes' door to the renderer: what it reads of them while their code may be
// absent — whether a session draws them (`drawsVolumes`), and the read side the renderer's own
// programs bind, which stays theirs: the camera's beer map the translucent layers read, its stand-in and its shader text, the shadows the
// lit passes read and their shader text, and whether the lit passes hold that read. Their code —
// the passes, their programs, tables and per-view state — is the `volumes` family's
// (`./volumesCode.ts`), fetched by the first image that wants it.
export { drawsVolumes } from './wanted.ts'
export { cameraStandIn, heterogeneousCameraOf } from './cameraMap.ts'
export { hvCameraReadWgsl } from './cameraReadWgsl.ts'
export { beerShadowReadWgsl } from './beerShadowReadWgsl.ts'
export { heterogeneousShadowBufferOf, volumeShadowsOn } from './volumeShadowRead.ts'

