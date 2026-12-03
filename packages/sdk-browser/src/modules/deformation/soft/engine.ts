/**
 * The deformation's door to the soft bodies: the source a simulation writes back and the
 * deformation's record reads (`SoftSource`), attached to a cooked model's meshes
 * (`cookedSoftSource`) and written each step the simulation lands (`receiveSoftSource`). The
 * deformation owns it — the shape its record copies, never a second render mesh —; the physics'
 * soft bodies and the placed rows read it here alone, so that reading it moves no other file of
 * the deformation (`check:module-borders`).
 */
export { cookedSoftSource, receiveSoftSource, type SoftSource } from './softSource.ts'
