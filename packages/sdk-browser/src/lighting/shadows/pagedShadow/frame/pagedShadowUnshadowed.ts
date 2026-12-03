// The lights of a frame no shadow map is planned for (`planNoShadows`, the shadows' plan where no
// light takes a shadow), and of every frame while the shadows' code is absent: the world's change
// boxes dropped as settled and no light reading a shadow — what the frame does of the shadows
// whatever their code. No pass.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'

/** No light reads a shadow this frame. */
export function unshadowLights(store: WebgpuPagesRuntime['lights']['store']) {
  for (let slot = 0; slot < store.count; slot++) store.assignSlice(slot, -1)
}

/** The frame's lights with no map: the change boxes they would stale settled, no light shadowed. */
export function shadowlessLights(lights: Pick<WebgpuPagesRuntime['lights'], 'changes' | 'store'>) {
  lights.changes.settled()
  unshadowLights(lights.store)
}
