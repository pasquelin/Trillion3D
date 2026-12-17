// The guide pass's images as its tests encode them: stand-ins of the display's colour and of the
// opaque depth, the camera's view-projection without jitter, a display of 8 × 4 pixels at a pixel
// ratio of one, drawn with no jitter at the display's size.
import type { GuideViewer, WebgpuGuidePass } from './guidePass.ts'
import type { GuideSet } from './guideSet.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

/** The display's colour a pass draws over. */
export const COLOR = { color: true } as unknown as GPUTextureView
/** The display's colour seen as light, which the grids draw over. */
export const LIGHT = { light: true } as unknown as GPUTextureView
/** The opaque depth a pass tests against. */
export const DEPTH = { depth: true } as unknown as GPUTextureView

/** A view straight down onto the plane `y = 0`, orthographic: x across the screen, z up it — the
 *  identity sees that plane edge on, and draws no grid on it. */
export const DOWN_VIEW = Float64Array.from([1, 0, 0, 0, 0, 0, 0.1, 0, 0, 1, 0, 0, 0, 0, 0.5, 1])

/** One image of `pass` over `guides` encoded on `encoder` over `COLOR` through `camera` (the
 *  identity unless given): tested against `depth` (`DEPTH` unless given), at `size` (8 × 4 unless
 *  given), for `viewer` (every view unless given). What `encode` answers: whether it drew. */
export const encodeImage = (
  pass: WebgpuGuidePass,
  encoder: GPUCommandEncoder,
  guides: GuideSet,
  {
    depth = DEPTH,
    size = [8, 4],
    viewer,
    camera = IDENTITY_MATRIX4,
  }: {
    depth?: GPUTextureView
    size?: readonly number[]
    viewer?: GuideViewer
    camera?: ArrayLike<number>
  } = {},
) =>
  pass.encode(
    encoder,
    guides,
    COLOR,
    LIGHT,
    depth,
    { viewProjection: camera },
    size,
    1,
    [0, 0],
    undefined,
    viewer,
  )
