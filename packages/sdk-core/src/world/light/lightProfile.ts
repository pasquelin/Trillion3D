/**
 * A LIGHT PROFILE (Unreal's IES Texture, `UTextureLightProfile`): the shape of the light a lamp gives, as an IES photometric file
 * measures it, which any point or spot light wears (`light.iesProfile = profile`), read toward the light's target and round its
 * node's own up. Made by `loader.lightProfile` from a file or its bytes, by the rules the compiler reads a scene's profiles with; a
 * world holds its texture while a light it shows wears it, and lets it go once none does.
 */
export interface LightProfile {
  /** Always `true`: tells a profile apart from a profile's id. */
  readonly isLightProfile: true
  /** The id the lights' records name it by: its own, never the file of a compiled profile. */
  readonly id: string
  /** Its brightness in candelas: the greatest candela of its file, 1000 for a file with none above 0. A light that wears it with
   *  `useIesBrightness` gives that, times its `iesBrightnessScale`, in place of its `intensity`. */
  readonly brightness: number
  /** Its texture: 256 × 256 half-floats, a row for each horizontal angle and a column for each vertical one, the share of the
   *  greatest candela each direction gives. */
  readonly texels: Uint16Array<ArrayBuffer>
}

/** The profiles read so far (`loader.lightProfile`), by id, each held weakly: a lamp that wears one holds it, by the profile or by its
 *  id (`Light.iesProfile`), as Unreal's light holds its IES texture; one nothing holds is let go. */
const read = new Map<string, WeakRef<LightProfile>>()
const gone = new FinalizationRegistry<string>((id) => read.delete(id))

/** Lists `profile` among the profiles read. */
export function holdReadProfile(profile: LightProfile) {
  read.set(profile.id, new WeakRef(profile))
  gone.register(profile, profile.id)
}

/** The profile read whose id is `id`, while anything holds it; none for the id of a cache's profile. */
export const readProfile = (id: string) => read.get(id)?.deref()
