import { defineModule } from '../descriptor.ts'

/**
 * The light profiles module: the shapes of the light the lamps give as IES photometric files
 * measure them (`light.iesProfile`), kept in one atlas the lit programs read. On unless a source
 * switches it off, so a page that says nothing draws its profiled lamps as it always did. Off,
 * every lamp shines as one with no profile — the image a scene that names none draws, its
 * intensity as its record says (a lamp that takes its profile's brightness keeps it) —: no profile
 * file of the cache is asked, no atlas is made, the lit programs are asked and bound as for such a
 * scene. Nothing is refused: a lamp's `iesProfile` is a field of its node, held as written, and
 * `loader.lightProfile` names no world, so it reads a file whatever a world says. The lamps' profiles
 * are worn again when it is switched back on, and the `lightProfileAtlas…` settings stay as
 * written. It has no parts.
 */
export const LIGHT_PROFILES_MODULE = defineModule({
  name: 'lightProfiles',
  summary:
    "The light profiles: the shapes of the lamps' light as IES files measure them, kept in one atlas the lit programs read.",
  enabledByDefault: true,
  requires: [],
  parts: [],
})
