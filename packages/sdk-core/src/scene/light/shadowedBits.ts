import { LIGHT_SHADOWED, type SceneLight } from './contracts.ts'

/** What the lights' shadowed values depend on beside the lights (`SceneLightStore.setShadowView`): `dynamicShadows`, the
 *  shadow quality is above 0; no rule of the settings sets it, the frame reads it from the shadow settings. */
export interface LightShadowView {
  /** Whether the dynamic shadows are on, which is the case while the shadow quality is above 0. */
  dynamicShadows: boolean
}

/** The view with the dynamic shadows on. */
export const NO_LIGHT_SHADOW_VIEW: Readonly<LightShadowView> = /* @__PURE__ */ Object.freeze({
  dynamicShadows: true,
})

export const shadowedBitsOf = (light: SceneLight, slotted: boolean, dynamicShadows: boolean) =>
  light.castsShadow
    ? dynamicShadows
      ? LIGHT_SHADOWED.dynamic
      : LIGHT_SHADOWED.static
    : light.lightPattern !== undefined && !slotted
      ? LIGHT_SHADOWED.static
      : LIGHT_SHADOWED.none
