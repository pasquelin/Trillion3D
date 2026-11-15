// Shared by the cloud trace tests: a trace key of the plain program, the quality settings at their defaults
// and the text of one function of a program.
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

/** The text of the function `name` of a program: from its header to the next top-level function. */
export const functionText = (code: string, name: string) => {
  const from = code.indexOf(`fn ${name}(`)
  const to = code.indexOf('\nfn ', from + 1)
  return code.slice(from, to < 0 ? undefined : to)
}
