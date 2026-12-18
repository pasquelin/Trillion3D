// The temporal pass's uniform as the shader runs of its kernels read it (`shaderRun`'s `view`):
// read by the update's tests (`viewTarget`, `movingEdge`, `movingSilhouette`, `fieldOwnTexel`), and
// the reprojection field's functions where the field is off.
import { historySampleLaws } from './historyWgsl.ts'

/** The history's laws of one sample a pixel. */
export const PASS_LAWS = historySampleLaws(1)

/** What the reprojection field reads, never called: the field is off (`view.fraction.w`). */
export const FIELD_OFF = Object.fromEntries(
  [
    'decodeReprojectionOffset',
    'decodeReprojectionBoundary',
    'historyWithinBoundary',
    'decodeReprojectionJacobian',
    'reprojectionUpscale',
    'screenVelocity',
  ].map((name) => [
    name,
    () => {
      throw new Error(`${name}: the field is off`)
    },
  ]),
)

/** The pass's uniform over a history of `history` pixels and a render of `render` pixels: the
 *  history's laws (`PASS_LAWS`), the shading grid of step 1, the exposure unchanged, then `fields`
 *  over them; every other field none. */
export const passView = (
  history: readonly [number, number],
  render: readonly [number, number],
  fields: Record<string, number[]> = {},
) =>
  new Proxy<Record<string, number[]>>(
    {
      viewport: [history[0], history[1], 1 / history[0], 1 / history[1]],
      render: [render[0], render[1], 1 / render[0], 1 / render[1]],
      history: [
        PASS_LAWS.samples,
        PASS_LAWS.hysteresis,
        PASS_LAWS.rejectedDrop,
        PASS_LAWS.movingDrop,
      ],
      fraction: [PASS_LAWS.speedInverse, 1, 0, 0],
      shadingStep: [1, 1, render[0], render[1]],
      preExposure: [1, 1, 0, 0],
      ...fields,
    },
    { get: (fields, name: string) => fields[name] ?? [0, 0, 0, 0] },
  )
