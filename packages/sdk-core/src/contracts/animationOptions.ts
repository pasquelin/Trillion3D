import {
  ANY_NUMBER as ANY,
  flagSetting as flag,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  contextReader,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * The run-time settings of the animation the GPU plays: the screen size under which an instanced
 * skinned object is drawn in its rest pose, and how the scene's animation banks play their tracks
 * (`packages/sdk-browser/src/modules/deformation/bankTracks.ts`). Run-time settings, as
 * `./settingRules.ts` says. An object's own screen size, when its job names one, is its
 * `skinnedInstance.animationMinScreenSize` (`./objectOptions.ts`).
 */

/** The animation's settings by field, each with the reference's default: a tenth of the screen
 *  under which an instanced skinned object stops animating — the diameter of its bounds over the
 *  view's height —, the banks' keys blended, the world's own pace. */
export const ANIMATION_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The screen size — an instanced skinned object's bounds' diameter over the view's height —
     *  under which it stops animating and is drawn in its rest pose; an object's own
     *  skinnedInstance.animationMinScreenSize overrides it. Takes a finite number of at least 0.
     *  @defaultValue 0.1 */
    animationMinScreenSize: nonNegative('animationMinScreenSize', 0.1),
    /** Whether a bank's track blends its two nearest keys; false, its pose is its earlier key's.
     *  @defaultValue true */
    animationBankInterpolation: flag('animationBankInterpolation', true),
    /** Scale of the world's seconds the banks' tracks advance by: 1 their own pace, 0 held.
     *  @defaultValue 1 */
    animationBankTimeScale: number('animationBankTimeScale', 1, ANY),
  }))()
/** The animation setting `field` of a runtime's context (`contextReader`): its default where the
 *  context holds none. */
export const readAnimationSetting = /* @__PURE__ */ contextReader(ANIMATION_RULES)
/** The field of one setting of the animation. */
export type AnimationField = keyof typeof ANIMATION_RULES
/** The animation's settings as a host writes them, by their fields: each its value, or nothing for
 *  its default. */
export type AnimationOptions = SettingOptions<typeof ANIMATION_RULES>
