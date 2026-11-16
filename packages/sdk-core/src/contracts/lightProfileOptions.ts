import {
  contextReader,
  flagSetting as flag,
  integerSetting as integer,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'
import { LIGHT_PROFILE_SLICES } from '../scene/light/contracts.ts'

/**
 * The run-time settings of the light profiles' atlas (`packages/sdk-browser/src/modules/lightProfiles/`): the
 * profiles the lights name (`SceneLight.iesProfile`) are kept in one texture, a slice each, made as large as
 * the profiles asked need and no larger, and made again when more are asked than it holds. Run-time settings,
 * as `./settingRules.ts` says: no compiler job names them, so no manifest carries them; each is read again at
 * each image, and each default is the reference's.
 *
 * - `lightProfileAtlasResolution` (256, from 16 to 4096): the texels a side of a slice; a profile of another side is resampled
 *   to it (bilinear, clamped) when it is written;
 * - `lightProfileAtlasMaxProfiles` (32, from 1 to `LIGHT_PROFILE_SLICES`): the most profiles the atlas holds; the slices it
 *   is made with are the profiles asked, up to this; a light whose profile has no slice shines as a lamp with none;
 * - `lightProfileAtlasForceUpdate` (off): writes every profile into the atlas again at every image;
 * - `lightProfileAtlasDebug` (off): draws the atlas, its slices and their use over the image (the diagnostic view
 *   `light-profile-atlas`), and its figures as text.
 */
export const LIGHT_PROFILE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The texels a side of a slice of the atlas of the light profiles, from 16 to 4096; 256 by
     *  default. Takes a whole number from 16 to 4096. @defaultValue 256 */
    lightProfileAtlasResolution: integer('lightProfileAtlasResolution', 256, [16, 4096]),
    /** The most profiles the atlas of the light profiles holds, from 1 to 32; 32 by default. Takes
     *  a whole number from 1 to 32. @defaultValue 32 */
    lightProfileAtlasMaxProfiles: integer('lightProfileAtlasMaxProfiles', 32, [
      1,
      LIGHT_PROFILE_SLICES,
    ]),
    /** Whether every profile is written into the atlas of the light profiles again at every image;
     *  false by default. @defaultValue false */
    lightProfileAtlasForceUpdate: flag('lightProfileAtlasForceUpdate', false),
    /** Whether the atlas of the light profiles is drawn over the image, each slice in a grid with a
     *  green border when a profile is in it and a grey one when it is free, with its figures as
     *  text (resolution, slices used, occupancy, profiles held, format); false by default.
     *  @defaultValue false */
    lightProfileAtlasDebug: flag('lightProfileAtlasDebug', false),
  }))()

/** The field of one setting of the light profiles' atlas. */
export type LightProfileField = keyof typeof LIGHT_PROFILE_RULES
/** The light profiles' settings as a host writes them, by their fields: each its value, or nothing for its default. */
export type LightProfileOptions = SettingOptions<typeof LIGHT_PROFILE_RULES>

/** Each frame's reading of one setting of the light profiles' atlas from a runtime's context. */
export const readLightProfileSetting = /* @__PURE__ */ contextReader(LIGHT_PROFILE_RULES)
