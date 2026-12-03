import type { EffectKind, EffectPass } from '../../../../../sdk-core/src/world/effect/chain.ts'
import type { Bloom } from '../../../../../sdk-core/src/world/effect/bloom.ts'
import type { DepthOfField } from '../../../../../sdk-core/src/world/effect/depthOfField.ts'
import type { MotionBlur } from '../../../../../sdk-core/src/world/effect/motionBlur.ts'
import type { Outline } from '../../../../../sdk-core/src/world/effect/outline.ts'
import {
  DEPTH_OF_FIELD_RULES,
  type DepthOfFieldValues,
} from '../../../../../sdk-core/src/contracts/depthOfFieldRules.ts'
import { BLOOM_RULES, type BloomValues } from '../../../../../sdk-core/src/contracts/bloomRules.ts'
import {
  GAUSSIAN_BLUR_RULES,
  type GaussianBlurValues,
} from '../../../../../sdk-core/src/contracts/gaussianBlurRules.ts'
import type { SettingRule } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  MOTION_BLUR_RULES,
  motionBlurIdle,
  type MotionBlurValues,
} from '../../../../../sdk-core/src/contracts/motionBlurOptions.ts'

/** Every built-in pass; a kind without its class here has no pass to draw (`never`). */
type BuiltIn = DepthOfField | MotionBlur | Bloom | Outline
/** The pass of one kind: what a renderer's implementation of that kind draws. */
export type EffectPassOf<K extends EffectKind> = Extract<BuiltIn, { kind: K }>

/** What the view's settings of each kind resolve to (`KIND_SWITCHES[kind].settings`): the values a
 *  pass of it is handed, by kind. A kind with no entry reads none. */
interface KindValues {
  /** The bloom's own settings and the Gaussian blur's, which its levels are blurred by. */
  bloom: BloomValues & GaussianBlurValues
  motionBlur: MotionBlurValues
  depthOfField: DepthOfFieldValues
}
/** The values of the view's settings kind `K` reads. */
export type ValuesOf<K extends EffectKind> = K extends keyof KindValues ? KindValues[K] : undefined

/** How the view's settings decide whether a pass of one kind draws. */
export interface KindSwitch<K extends EffectKind> {
  /** The rules of the settings the view holds for the kind (`KindValues`). */
  readonly settings?: Readonly<Record<string, SettingRule>>
  /** Whether the settings turn the kind off: a pass of it then draws nothing, and the image is drawn
   *  as without it. */
  readonly off?: (values: ValuesOf<K>) => boolean
  /** Whether a pass of the kind draws nothing as the view's settings leave it, in place of the pass's
   *  own `idle`: the strength and the reach of a pass may be set by the view, an idle pass of its
   *  own then drawing. */
  readonly idle?: (pass: EffectPassOf<K>, values: ValuesOf<K>) => boolean
}

/**
 * WHAT DECIDES WHETHER A PASS OF EACH KIND DRAWS, besides the effects module's word on its kind: the
 * settings the view holds of it, what turns it off, what leaves a pass of it idle. Light: no code of
 * a kind, read by the frame (`KIND_RULES`, `../kindSettings.ts`) and by the families a frame waits
 * for (`chainMayDraw`) alike, so both decide by one rule (`passDraws`).
 */
export const KIND_SWITCHES: { readonly [K in EffectKind]: KindSwitch<K> } = {
  depthOfField: {
    settings: DEPTH_OF_FIELD_RULES,
    off: (values) => values.depthOfFieldQuality === 'off',
  },
  motionBlur: {
    settings: MOTION_BLUR_RULES,
    off: (values) => values.motionBlurQuality === 'off',
    idle: motionBlurIdle,
  },
  bloom: {
    settings: { ...BLOOM_RULES, ...GAUSSIAN_BLUR_RULES },
    off: (values) => values.bloomQuality === 'off',
  },
  outline: {},
}

/**
 * Whether `pass` draws as the view's settings of its kind leave it — `valuesOf(kind)`, read only
 * where they decide —: not idle, of its own or as the view sets its strength and reach where its
 * kind says (`idle`), and not turned off by them (`off`). Its kind switched on by the effects module
 * is its caller's to ask.
 */
export function passDraws(pass: EffectPass, valuesOf: (kind: EffectKind) => unknown) {
  const { idle, off } = KIND_SWITCHES[pass.kind] as {
    idle?: (pass: EffectPass, values: unknown) => boolean
    off?: (values: unknown) => boolean
  }
  if (idle ? idle(pass, valuesOf(pass.kind)) : pass.idle) return false
  return !off?.(valuesOf(pass.kind))
}
