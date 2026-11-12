// A camera's post-process settings: Unreal's `UCameraComponent::PostProcessSettings` and
// `PostProcessBlendWeight`, the fields of `FPostProcessSettings` the engine has, each a setting of
// the world's (`../../runtime/settingFamilies.ts`) a camera's view sets over the world's
// (`FSceneView::OverridePostProcessSettings`). The renderer blends them for the view it draws
// (`packages/sdk-browser/src/frame/render/cameraPost.ts`).
import { SETTING_FAMILIES } from '../../runtime/settingFamilies.ts'
import { GRADE_FIELDS, type GradeField } from '../../contracts/colorGradingOptions.ts'
import { SHARPEN_MOST } from '../../contracts/filmOptions.ts'
import {
  nonNegativeSetting,
  numberSetting,
  resolveSetting,
  sameValue,
  type SettingOptions,
  type SettingRule,
  type SettingValue,
} from '../../contracts/settingRules.ts'
import { refusal } from '../../contracts/nameMatch.ts'
import type { UnionToIntersection } from '../../runtime/joined.ts'
import { DEFAULT_VIGNETTE } from '../../scene/core/environment.ts'

/**
 * The fields of the world's settings a camera's post-process may set, by family: those of Unreal's
 * `FPostProcessSettings` the engine has — the automatic and local exposure and the manual camera,
 * the film grain, colour fringe, vignette's shape and scene tint, the film curve, white balance and
 * colour grade, the screen-space ambient occlusion and its ray-traced one, the screen-space
 * reflections' intensity, quality and roughness —, never a setting Unreal keeps in a console
 * variable. The colour grade's eighty numbers (`GRADE_FIELDS`) join the colour family's.
 */
const FAMILY_FIELDS = {
  exposure: [
    'exposureBias',
    'exposureMinBrightness',
    'exposureMaxBrightness',
    'exposureHistogramLogMin',
    'exposureHistogramLogMax',
    'exposureLowPercent',
    'exposureHighPercent',
    'exposureSpeedUp',
    'exposureSpeedDown',
    'exposureMethod',
    'exposureApplyPhysicalCamera',
    'exposureCameraShutterSpeed',
    'exposureCameraIso',
    'localExposureHighlightContrast',
    'localExposureShadowContrast',
    'localExposureDetailStrength',
    'localExposureBlurBlend',
    'localExposureBlurSize',
    'localExposureMiddleGreyBias',
    'localExposureHighlightThreshold',
    'localExposureShadowThreshold',
    'localExposureHighlightThresholdStrength',
    'localExposureShadowThresholdStrength',
  ],
  film: [
    'filmGrainIntensity',
    'filmGrainIntensityShadows',
    'filmGrainIntensityMidtones',
    'filmGrainIntensityHighlights',
    'filmGrainShadowsMax',
    'filmGrainHighlightsMin',
    'filmGrainHighlightsMax',
    'filmGrainScaleX',
    'filmGrainScaleY',
    'chromaticAberration',
    'chromaticAberrationStartOffset',
    'vignetteType',
    'vignetteColorRed',
    'vignetteColorGreen',
    'vignetteColorBlue',
    'vignetteCenterX',
    'vignetteCenterY',
    'vignetteSizeX',
    'vignetteSizeY',
    'vignetteSoftness',
    'sceneColorTintRed',
    'sceneColorTintGreen',
    'sceneColorTintBlue',
  ],
  colorGrading: [
    'tonemappingMethod',
    'filmSlope',
    'filmToe',
    'filmShoulder',
    'filmBlackClip',
    'filmWhiteClip',
    'blueCorrection',
    'expandGamut',
    'toneCurveAmount',
    'temperatureType',
    'whiteTemperature',
    'whiteTint',
    'colorCorrectionShadowsMax',
    'colorCorrectionHighlightsMin',
    'colorCorrectionHighlightsMax',
  ],
  ambientOcclusion: [
    'ambientOcclusionIntensity',
    'ambientOcclusionStaticFraction',
    'ambientOcclusionRadius',
    'ambientOcclusionRadiusInWorldSpace',
    'ambientOcclusionFadeDistance',
    'ambientOcclusionFadeRadius',
    'ambientOcclusionPower',
    'ambientOcclusionBias',
    'ambientOcclusionQuality',
    'ambientOcclusionMipBlend',
    'ambientOcclusionMipScale',
    'ambientOcclusionMipThreshold',
    'rayTracedAmbientOcclusionEnabled',
    'rayTracedAmbientOcclusionPostProcessSamplesPerPixel',
    'rayTracedAmbientOcclusionRadius',
    'rayTracedAmbientOcclusionIntensity',
  ],
  screenSpaceTracing: [
    'screenReflectionQuality',
    'screenReflectionIntensity',
    'screenReflectionMaxRoughness',
  ],
} as const

/** The families of the world's settings a camera's post-process sets fields of. */
type PostFamily = keyof typeof FAMILY_FIELDS

/** The display's two numbers a camera's post-process sets over the world's own (`world.vignette`,
 *  `world.sharpness`): Unreal's `VignetteIntensity` and `Sharpen`. */
const DISPLAY_RULES = {
  /** The vignette darkening the corners of the image, at least 0. */
  vignette: nonNegativeSetting('vignette', DEFAULT_VIGNETTE),
  /** The sharpening of the image, from 0 to `SHARPEN_MOST`. */
  sharpness: numberSetting('sharpness', 0, [0, SHARPEN_MOST]),
} as const

/**
 * What a camera's post-process may set (`Camera.postProcessSettings`), each field the world's
 * setting of that name, which the camera's view takes over the world's — a number blended the
 * camera's weight of the way from the world's to the camera's, the rest the camera's whole
 * (`cameraPostBlendsWhole`) —, and the world's vignette and sharpening (`vignette`, `sharpness`). A
 * field left out, or `null`, leaves the world's.
 */
export type CameraPostProcessSettings = UnionToIntersection<
  {
    // The settings of each family the camera holds, as a page writes them.
    [N in PostFamily]: Pick<
      SettingOptions<(typeof SETTING_FAMILIES)[N]['rules']>,
      Extract<
        keyof SettingOptions<(typeof SETTING_FAMILIES)[N]['rules']>,
        (typeof FAMILY_FIELDS)[N][number] | (N extends 'colorGrading' ? GradeField : never)
      >
    >
  }[PostFamily]
> &
  SettingOptions<typeof DISPLAY_RULES>

/** The fields of `family` a camera's post-process holds: its list, the grade's eighty numbers
 *  joining the colour family's. */
const fieldsOf = (family: string, fields: readonly string[]) =>
  family === 'colorGrading' ? [...fields, ...GRADE_FIELDS.map((grade) => grade.field)] : fields

/** The rule of each field a camera's post-process holds, made at its first ask. */
let rules: Readonly<Record<string, SettingRule>> | undefined

/** The rule of each field a camera's post-process holds (`CameraPostProcessSettings`), by field. */
export function cameraPostRules() {
  if (rules) return rules
  const made: Record<string, SettingRule> = { ...DISPLAY_RULES }
  for (const [family, fields] of Object.entries(FAMILY_FIELDS)) {
    const own = SETTING_FAMILIES[family as PostFamily].rules as Record<string, SettingRule>
    for (const field of fieldsOf(family, fields)) made[field] = own[field]!
  }
  return (rules = made)
}

/** The family each field a camera's post-process holds belongs to, `'display'` for the vignette and
 *  sharpening: what a form lists them by. */
export const cameraPostFamilies = () =>
  Object.fromEntries([
    ...Object.keys(DISPLAY_RULES).map((field) => [field, 'display']),
    ...Object.entries(FAMILY_FIELDS).flatMap(([family, fields]) =>
      fieldsOf(family, fields).map((field) => [field, family]),
    ),
  ]) as Readonly<Record<string, PostFamily | 'display'>>

/** The two numbers Unreal sets whole rather than blends (`SET_PP`): the ray-traced occlusion's. */
const WHOLE_NUMBERS: ReadonlySet<string> = new Set([
  'rayTracedAmbientOcclusionRadius',
  'rayTracedAmbientOcclusionIntensity',
])

/** Whether a camera's view takes `field` whole once its weight is above 0, as Unreal's `SET_PP`
 *  does — a switch, a choice, a whole number and the two numbers it sets so —, rather than blended
 *  its weight of the way (`LERP_PP`): every other number. */
export const cameraPostBlendsWhole = (field: string, rule: SettingRule) =>
  rule.kind !== 'float' || WHOLE_NUMBERS.has(field)

const refuse = refusal('postProcessSettings')

/** Whether `settings` holds what `held` holds (`resolveCameraPost`'s): the same fields — each one a
 *  camera's post-process holds, one left out or `null` holding none — of the same values, a vector
 *  by its parts. A write of them changes nothing, so it is neither checked again nor drawn; one
 *  naming a field no camera holds is never the same, and goes on to be refused. Nothing allocated. */
export function sameCameraPost(held: Readonly<Record<string, unknown>> | null, settings: unknown) {
  if (held === settings) return true
  if (settings === null || typeof settings !== 'object') return false
  const own = cameraPostRules(),
    named = settings as Record<string, unknown>
  let count = 0
  for (const field in named) {
    if (!Object.hasOwn(named, field)) continue
    if (!Object.hasOwn(own, field)) return false
    const value = named[field]
    if (value === undefined || value === null) continue
    if (!held || !Object.hasOwn(held, field)) return false
    if (!sameValue(held[field] as SettingValue, value as SettingValue)) return false
    count++
  }
  // As many fields as it holds, each named above: the same settings.
  for (const _held in held) count--
  return count === 0
}

/** `settings` checked and frozen: each field one a camera's post-process holds, each value one its
 *  rule takes (`resolveSetting`, refused by name), the fields left out or `null` dropped; `null`
 *  when none is left. */
export function resolveCameraPost(
  settings: CameraPostProcessSettings | null,
): Readonly<Record<string, unknown>> | null {
  if (settings === null) return null
  if (typeof settings !== 'object')
    return refuse(`must be an object or null, got ${String(settings)}`)
  const own = cameraPostRules(),
    held: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(settings)) {
    if (!Object.hasOwn(own, field)) refuse(`${field} is no setting a camera's post-process holds`)
    if (value !== undefined && value !== null)
      held[field] = resolveSetting(own[field]!, value as never)
  }
  return Object.keys(held).length ? Object.freeze(held) : null
}
