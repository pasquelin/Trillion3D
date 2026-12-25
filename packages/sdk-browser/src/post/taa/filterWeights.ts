/**
 * The current image's weights in the resolve (`resolveWgsl.ts`): `1 − 1.9·x² + 0.9·x⁴` of the
 * squared distance `x²` in footprints, saturated, so zero from one footprint on — a polynomial fit
 * of a Gaussian-like window that needs no exponential and reaches zero exactly. A sample's spatial
 * weight (`taaWindow`) adds the minimal contribution of 0.005 the history update gives it, so
 * every sample of the kernel weighs and a pixel far from every texel still gets an image; the
 * alignment of the nearest texel, the image's weight in the history (`taaAlignment`), adds none.
 * The CPU models
 * run this very text (`filterWeights.fixture.ts`).
 */
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { FULL_PRECISION, HALF_PRECISION, type Precision } from './colorSpaceWgsl.ts'

/** The minimal contribution of a sample of the kernel: no weight sum of the 3×3 is ever zero. */
const MINIMAL_CONTRIBUTION = 0.005

const windowText = ({ F, S }: Precision) => `fn taaKernel${S}(d2:${F},minimal:${F})->${F}{
 let x2=saturate(d2);
 return saturate((0.9*x2-1.9)*x2+1.0+minimal);
}
fn taaWindow${S}(d2:${F})->${F}{return taaKernel${S}(d2,${MINIMAL_CONTRIBUTION});}
fn taaAlignment${S}(d2:${F})->${F}{return taaKernel${S}(d2,0.0);}`

const TAA_WINDOW_WGSL = wgslBlock('TAA_WINDOW_WGSL', [], windowText(FULL_PRECISION))
const TAA_WINDOW_HALF_WGSL = wgslBlock(
  'TAA_WINDOW_HALF_WGSL',
  HALF_PRECISION.enable,
  windowText(HALF_PRECISION),
)
/** The window in precision `p`, its names suffixed by `p.S` (`Precision`). */
export const taaWindowWgsl = (p: Precision) =>
  p === HALF_PRECISION ? TAA_WINDOW_HALF_WGSL : TAA_WINDOW_WGSL

const toldText = ({ F, S }: Precision) => `fn taaAlignmentTold${S}(d2:${F},told:bool)->${F}{
 let x2=saturate(d2);
 return select(taaAlignment${S}(d2),saturate((1.0-x2)*(1.0-0.9*x2)),told);
}`
const TAA_ALIGNMENT_TOLD_WGSL = wgslBlock(
  'TAA_ALIGNMENT_TOLD_WGSL',
  [TAA_WINDOW_WGSL],
  toldText(FULL_PRECISION),
)
const TAA_ALIGNMENT_TOLD_HALF_WGSL = wgslBlock(
  'TAA_ALIGNMENT_TOLD_HALF_WGSL',
  [TAA_WINDOW_HALF_WGSL],
  toldText(HALF_PRECISION),
)
/** The alignment of the nearest texel in a program that takes the water's samples where they were read (`placed`). Where the texel
 *  told its place it is zero from one footprint on in 16 bits too: rounded there, the sum of `taaAlignment` leaves 2⁻¹¹, which the
 *  update takes for a sample, and a history that slides under the ripples was thrown away at each pixel without one (#1774). Any other
 *  pixel keeps `taaAlignment`: the finest detail lies nearer the scene with it, dots and all. */
export const taaAlignmentToldWgsl = (p: Precision) =>
  p === HALF_PRECISION ? TAA_ALIGNMENT_TOLD_HALF_WGSL : TAA_ALIGNMENT_TOLD_WGSL
