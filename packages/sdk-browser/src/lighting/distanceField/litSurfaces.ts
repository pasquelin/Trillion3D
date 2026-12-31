import { surfaceJournals } from '../../geometry/pages/surfaceWrites.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { surfaceEmitsLight } from '../../materials/surface/surfaceEmission.ts'

/**
 * THE SURFACES THAT BEGIN OR STOP GIVING LIGHT (`surfaceEmitsLight`), read from the journal of the surfaces' writes: a write of a
 * surface moves no root, so the placements' flags are polled for it only then. A surface whose colour is written each image is
 * compared each image and polls once: at its first write, which nothing read before. One whose record is held — the image shows it as
 * it was until the programs of its write landed (`../../materials/table/materialHold.ts`) — waits for the image that shows it.
 */
export function createLitSurfaces() {
  const written = surfaceJournals.open(),
    lit = new WeakMap<PageSurface, boolean>()
  let holds: ((surface: object) => boolean) | undefined
  const held = (surface: object) => !!holds?.(surface)
  return {
    /** Whether the image still shows `surface` as it was, as the last `changed` was told. */
    held,
    /** Whether a surface written since the last call, that the image shows as written (`holding`, the material table's `holds`), may give
     *  light where it gave none, or none where it did. */
    changed(holding?: (surface: object) => boolean) {
      holds = holding
      if (!written.size) return false
      let changed = false
      for (const surface of written) {
        if (held(surface)) {
          // What its placements were told meanwhile is not known: it polls as it is shown.
          lit.delete(surface)
          continue
        }
        written.delete(surface)
        const emits = surfaceEmitsLight(surface)
        if (lit.get(surface) === emits) continue
        lit.set(surface, emits)
        changed = true
      }
      return changed
    },
    dispose: () => surfaceJournals.close(written),
  }
}
