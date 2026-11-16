import { viewProbeSettings } from '../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import { kernelShapeOf, viewProbeSources } from '../../modules/bounce/kit.fixture.ts'

export const sources = viewProbeSources(
  kernelShapeOf(viewProbeSettings({ viewProbes: 'ultra' })),
  undefined,
  undefined,
  undefined,
  undefined,
  false,
)
export const code = <K extends keyof typeof sources>(name: K) => sources[name]!.code

/** The greatest distance a gathered texel tells, in metres: the greatest half float, in centimetres. */
export const MAX_HIT = 65504 / 100

/** The 8-bit unsigned normalised code the reference gives a hit distance, and the distance its filter reads back. */
export const encoded = (d: number) =>
  d < 0 ? 0 : Math.round(Math.min(1, Math.sqrt(d / MAX_HIT) * (254 / 255) + 1 / 255) * 255)
export const decoded = (code: number) => ((code / 255) ** 2 * MAX_HIT - 1 / 255) * (255 / 254)
