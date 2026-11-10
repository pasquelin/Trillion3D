import type { LightProfile } from '../../../sdk-core/src/world/light/lightProfile.ts'
import { createLightProfileRegistry } from '../lighting/lightProfile/profileSync.ts'
import type { EngineContext } from '../session/engine/types.ts'

/**
 * The session's hold of the profiles a page read (`LightProfile`, `loader.lightProfile`) that the world's lamps wear: each handed to
 * the profiles the session holds (`EngineContext.lightProfiles`) once, by the id the lamps' records name it by, and let go once no
 * shown lamp wears it — the atlas frees its slice as the lamps stop naming it. A session opened again is handed them all again.
 */
export function createExplorerLightProfileApi({
  check,
  context,
}: {
  check: () => void
  context: EngineContext
}) {
  const handed = new Set<string>()
  return {
    /** Holds the profiles `used` names, by id, and lets go of those it held that it names no more. */
    syncLightProfiles(used: ReadonlyMap<string, LightProfile>) {
      check()
      const profiles = (context.lightProfiles ??= createLightProfileRegistry())
      for (const [id, profile] of used)
        if (!handed.has(id)) {
          profiles.register(id, profile)
          handed.add(id)
        }
      for (const id of handed)
        if (!used.has(id)) {
          profiles.forget(id)
          handed.delete(id)
        }
    },
  }
}
