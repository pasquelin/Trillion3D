// The settings and the view lanes a still frame of the reflections writes, shared by the view's lane tests.
import { REFLECTION_VIEW_AT } from '../rays/view/viewLayout.ts'
import { stillView } from './viewWrite.fixture.ts'
import { REFLECTION_RULES } from '../../../../sdk-core/src/contracts/reflectionOptions.ts'
import { resolveReflections } from '../../../../sdk-core/src/contracts/reflectionResolve.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { viewProbeSettings } from '../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'

/** The reflections' settings the options give, over the view probes' the options give too. */
export const reflections = (options: object) =>
  resolveReflections(resolveSettings(REFLECTION_RULES, options), viewProbeSettings(options))

/** The lanes of the view a still frame writes, each as four words (`uints` as they are, the others as floats). */
export function lanesOf(extra: object) {
  const { sent, write, held, frame } = stillView(extra)
  write(frame, held)
  const words = (field: keyof typeof REFLECTION_VIEW_AT) =>
    sent.bits.slice(REFLECTION_VIEW_AT[field], REFLECTION_VIEW_AT[field] + 4)
  const floats = (field: keyof typeof REFLECTION_VIEW_AT) => {
    const lane = words(field)
    return [...new Float32Array(lane.buffer, lane.byteOffset, 4)].map((x) => Math.fround(x))
  }
  return { words, floats }
}
