// Shared by the cloud trace tests: a trace key of the plain program and the quality settings at their defaults.
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import { SKY_QUALITY_RULES } from '../../../../../sdk-core/src/modules/sky/quality.ts'
import type { CloudTraceKey } from './traceExtraLayout.ts'

export const KEY: CloudTraceKey = {
  depth: 'scene',
  minMaxDepth: false,
  emptySpace: false,
  opaqueShadow: false,
  localLights: false,
  skyLight: false,
  volumeShadowMap: false,
  closestDepth: false,
  debugView: 0,
}

export const QUALITY = resolveSettings(SKY_QUALITY_RULES, {})
