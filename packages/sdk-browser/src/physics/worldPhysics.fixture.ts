import { createWorldModules } from '../session/world/worldModules.ts'
import { createWorldPhysics } from './worldPhysics.ts'

/** A world's physics made alone, with no world around it — a test's, a reading of its fields by
 *  name —, its life bound to the physics module of modules of its own: switched as a world's is,
 *  by the module's hooks alone (`WorldModules.bindPhysics`), never by a second path. */
export const worldPhysicsAlone = (
  runtime: Parameters<typeof createWorldPhysics>[0],
  root: Parameters<typeof createWorldPhysics>[1],
  camera: Parameters<typeof createWorldPhysics>[2],
  options?: Parameters<typeof createWorldPhysics>[3],
  sight?: Parameters<typeof createWorldPhysics>[6],
) =>
  createWorldPhysics(
    runtime,
    root,
    camera,
    options,
    undefined,
    createWorldModules({ canvas: {} as HTMLCanvasElement, changed() {} }).bindPhysics,
    sight,
  )
