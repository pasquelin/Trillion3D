import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import type { LightProfile } from '../../../../../sdk-core/src/world/light/lightProfile.ts'
import { checked } from '../../../geometry/cluster/checked.ts'
import { bytesOf, heldTexel } from '../profileCodec.ts'
import { holdReadProfile } from '../readProfiles.ts'
import { profileTexels } from './iesGrid.ts'
import { parseIes } from './iesRead.ts'

/** The brightness, in candelas, of a profile whose greatest candela is 0 or less: the compiler's (`DEFAULT_BRIGHTNESS`). */
const DEFAULT_BRIGHTNESS = 1000

/** The profiles read so far: each one's id is its count, never the name of a compiled profile's file. */
let read = 0

/**
 * THE LIGHT PROFILE OF AN IES FILE, read in the page (`loader.lightProfile`), fetched on first use: the file read and its candela
 * resampled into the profile's texture, divided by its greatest candela, as the compiler makes the profile of a scene's lamp
 * (`iesRead.ts`, `iesGrid.ts`); its texels taken as the engine takes those of a compiled profile (`heldTexel`), and its brightness the
 * greatest candela, 1000 for a file with none above 0. The engine finds it by its id while it is held (`holdReadProfile`).
 * @throws EngineError `INVALID_SCENE_LIGHT` naming why the file is not read.
 */
export function readLightProfile(bytes: ArrayBuffer | ArrayBufferView): LightProfile {
  let photometry
  try {
    photometry = parseIes(bytesOf(bytes))
  } catch (error) {
    const why = (error as Error).message
    throw new EngineError('INVALID_SCENE_LIGHT', `IES file: ${why}`, { why })
  }
  const most = photometry.maxCandela
  const profile = Object.freeze({
    isLightProfile: true as const,
    id: `light-profile-read-${++read}`,
    brightness: most > 0 && Number.isFinite(most) ? most : DEFAULT_BRIGHTNESS,
    texels: profileTexels(photometry).map(heldTexel),
  })
  holdReadProfile(profile)
  return profile
}

/** The light profile of the IES file at `source`, an address fetched, or its bytes (`readLightProfile`). */
export async function lightProfileOf(source: string | ArrayBuffer | ArrayBufferView) {
  return readLightProfile(
    typeof source === 'string' ? await (await checked(source)).arrayBuffer() : source,
  )
}
