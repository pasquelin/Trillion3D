import { surfaceJournals } from '../../geometry/pages/surfaceWrites.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { surfaceEmitsLight } from '../../materials/surface/surfaceEmission.ts'

/**
 * THE SURFACES THAT BEGIN OR STOP GIVING LIGHT (`surfaceEmitsLight`), read from the journal of the surfaces' writes: a write of a
 * surface moves no root, so the placements' flags are polled for it only then. A surface whose colour is written each image is
 * compared each image and polls once: at its first write, which nothing read before.
 */
export function createLitSurfaces() {
  const written = surfaceJournals.open(),
    lit = new WeakMap<PageSurface, boolean>()
  return {
    /** Whether a surface written since the last call may give light where it gave none, or none where it did. */
    changed() {
      // Emptying a set makes it a new table: an empty one is left as it is.
      if (!written.size) return false
      let changed = false
      for (const surface of written) {
        const emits = surfaceEmitsLight(surface)
        if (lit.get(surface) === emits) continue
        lit.set(surface, emits)
        changed = true
      }
      written.clear()
      return changed
    },
    dispose: () => surfaceJournals.close(written),
  }
}
