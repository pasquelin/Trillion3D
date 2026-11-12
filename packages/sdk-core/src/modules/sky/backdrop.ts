import { DEG2RAD } from '../../../../math/src/constants.ts'
import { fieldsOf, refusal } from '../../contracts/nameMatch.ts'
import {
  ANY_NUMBER as ANY,
  flagSetting as flag,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  resolveSettings,
  rulesOf,
  type SettingValues,
} from '../../contracts/settingRules.ts'
import { isTexture, type Texture } from '../../texture/contract.ts'

/**
 * THE BACKDROP PART OF THE SKY MODULE: a picture of the surroundings — a photograph, a painted sky
 * or a film, equirectangular, its centre facing -z, ahead of a camera not turned, as Unreal's
 * long-lat cubemap faces its -Y — as Unreal's HDRI Backdrop shows one: the image
 * behind every surface, and the sky light's picture (`skyLightSource`). It is drawn at infinity
 * where no surface is, with no mesh: no parallax, no distance past which a surface is hidden, in
 * every view, orthographic ones included, the fog and the clouds laid over it as over a sky
 * material. A part with no `map` shows nothing. Run-time settings, as
 * `../../contracts/settingRules.ts` says, the HDRI Backdrop's own:
 * - `intensity` (1): what the picture's light is multiplied by, in the image and in the sky light
 *   it gives (`Intensity`);
 * - `rotation` (0, degrees): the picture turned about the up axis, counter-clockwise seen from
 *   above, the sky light's picture with it (the actor's yaw);
 * - `visible` (true): off, the backdrop is neither drawn nor the sky light's picture — the light
 *   takes its own sky —, its picture kept on the device, so showing it again sends nothing
 *   (`SetVisibility`, the actor's components with it);
 * - `map`, the field that is no setting: the picture, any texture of a picture or of raw texels
 *   (`texture.image`, `.canvas`, `.video`, `.data`, half floats and floats among them): bytes are a
 *   picture's colours, decoded from sRGB, half floats and floats linear light, whatever the
 *   texture's `colorSpace`, as a material's colour map reads them.
 */
export const BACKDROP_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Factor on the picture's light, in the image and in the sky light it gives (the HDRI
     *  Backdrop's Intensity). Takes a finite number of at least 0. @defaultValue 1 */
    intensity: nonNegative('intensity', 1),
    /** Degrees the picture is turned about the up axis, counter-clockwise seen from above; the sky
     *  light turns with it. @defaultValue 0 */
    rotation: number('rotation', 0, ANY),
    /** Whether the picture is drawn and lights the sky light; off, it stays on the device and the
     *  light takes its own sky. @defaultValue true */
    visible: flag('visible', true),
  }))()

/** The part as the frame reads it: its settings and its picture. */
export interface BackdropPart {
  readonly settings: SettingValues<typeof BACKDROP_RULES>
  readonly map: Texture
}

/** The layouts of a picture a backdrop shows: a picture the page holds, or raw texels. */
const PICTURE_LAYOUTS = ['2d', 'data']

/**
 * The part's merged fields read once: its settings, each its default where the fields hold none,
 * and its picture; none where no picture is given.
 * @throws TypeError naming a field the part does not have, a value a field does not take, or a
 * `map` that is no picture.
 */
export function resolveBackdrop(fields: Readonly<Record<string, unknown>>) {
  const refuse = refusal('backdrop')
  const held = fieldsOf(
    fields,
    [...Object.keys(BACKDROP_RULES), 'map'],
    'the backdrop part',
    refuse,
  )
  const settings = resolveSettings(BACKDROP_RULES, held)
  const map = held.map as Texture | null | undefined
  if (map == null) return undefined
  if (!isTexture(map) || !PICTURE_LAYOUTS.includes(map.layout))
    return refuse('map takes the texture of an equirectangular picture, or of raw texels')
  return { settings, map } satisfies BackdropPart
}

/** Whether the backdrop is shown and lights the sky light: a picture given and `visible`. */
export const backdropShown = (part: BackdropPart | undefined) => !!part?.settings.visible

/** The angle the picture is turned about the up axis, in radians. */
export const backdropRotation = (part: BackdropPart) => part.settings.rotation * DEG2RAD
