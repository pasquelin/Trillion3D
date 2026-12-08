// The guide pass's images as its tests encode them: stand-ins of the display's colour and of the
// opaque depth, the camera's view-projection without jitter, a display of 8 × 4 pixels at a pixel
// ratio of one, drawn with no jitter at the display's size.
import type { GuideViewer, WebgpuGuidePass } from './guidePass.ts'
import type { GuideSet } from './guideSet.ts'

/** The identity view-projection: a camera with no jitter. */
export const IDENTITY = Float64Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0))
/** The display's colour a pass draws over. */
export const COLOR = { color: true } as unknown as GPUTextureView
/** The opaque depth a pass tests against. */
export const DEPTH = { depth: true } as unknown as GPUTextureView

/** One image of `pass` over `guides` encoded on `encoder` over `COLOR` through `IDENTITY`: tested
 *  against `depth` (`DEPTH` unless given), at `size` (8 × 4 unless given), for `viewer` (every view
 *  unless given). What `encode` answers: whether it drew. */
export const encodeImage = (
  pass: WebgpuGuidePass,
  encoder: GPUCommandEncoder,
  guides: GuideSet,
  {
    depth = DEPTH,
    size = [8, 4],
    viewer,
  }: { depth?: GPUTextureView; size?: readonly number[]; viewer?: GuideViewer } = {},
) =>
  pass.encode(
    encoder,
    guides,
    COLOR,
    depth,
    { viewProjection: IDENTITY },
    size,
    1,
    [0, 0],
    undefined,
    viewer,
  )
