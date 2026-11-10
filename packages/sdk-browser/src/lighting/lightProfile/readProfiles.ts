import type { LightProfile } from '../../../../sdk-core/src/world/light/lightProfile.ts'

/** The profiles a page read (`loader.lightProfile`), by id, each held weakly: the engine reads one while the page or a light wearing
 *  it holds it, and never keeps it past them — an atlas holds its slice only while a lamp names it (`createLightProfileSync`). */
const read = new Map<string, WeakRef<LightProfile>>()
const gone = new FinalizationRegistry<string>((id) => read.delete(id))

/** Lists `profile` among the profiles read. */
export function holdReadProfile(profile: LightProfile) {
  read.set(profile.id, new WeakRef(profile))
  gone.register(profile, profile.id)
}

/** The profile read whose id is `id`; none for the id of a cache's profile. */
export const readProfile = (id: string) => read.get(id)?.deref()
