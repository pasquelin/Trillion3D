import type { CapturePage } from '../../../../../sdk-core/src/lighting/surfaceAtlas/captures.ts'
import type { ImprintView } from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintViews.ts'
import type { JoinedObject } from '../../../../../sdk-core/src/runtime/joined.ts'

/**
 * THE SEAM BETWEEN THE SURFACE ATLAS AND THE RASTER OF THE IMPRINTS' VIEWS (`imprintRaster.ts`). The surface
 * atlas decides which pages of which imprints are captured in an image (`updateSurfaceAtlas`) and where
 * each is drawn in the capture atlas; the raster draws them — the surface each page's view sees, as the
 * visibility the engine's raster writes — and the cache shades and copies what it drew (`shade.ts`,
 * `copy.ts`).
 *
 * The raster is given the capture atlas's two textures it writes (`CaptureTargets`): the identifier
 * of the nearest triangle of each texel (`ids`, `(row + 1) << 8 | triangle`, 0 where none: the
 * visibility buffer's own word, `../../../visibility/visWords.ts`) and its depth (`depth`, the engine's
 * reversed depth, 1 at the outer face of the page's imprint and 0 at its inner one), and the pages of the
 * image with the view each is drawn from (`ImprintView`: an orthographic view of the imprint whose picture
 * is the page, to be drawn into `rect` of the capture atlas). It returns the one image it drew.
 */

/** The capture atlas's textures the raster writes. */
interface CaptureTargets {
  /** Their side, in texels. */
  readonly side: number
  /** The views an image draws at most: the identifier texture holds a record for each past its image
   *  (`../../../visibility/shader/pixelTriangleWgsl.ts`). */
  readonly viewRows: number
  /** The identifier of the nearest triangle of each texel: `r32uint`, a storage texture. */
  readonly ids: GPUTextureView
  /** The depth of that triangle: `r32float`, a storage texture. */
  readonly depth: GPUTextureView
  /** The albedo, the normal and the emission of each texel: `rgba8unorm`, `rgba8unorm`, `r32uint`, storage textures the clear empties
   *  and the resolve writes (`../copy.ts`). */
  readonly albedo: GPUTextureView
  readonly normal: GPUTextureView
  readonly emissive: GPUTextureView
}

/**
 * What the raster drew: the visibility of the pages `pages` — indices into the pages of the
 * image's work, valid until the next draw — as the rows of `rows` name them. Every page of the image is in
 * it but those that could not be drawn. The surfaces' shading places a texel on its triangle by the view of the texel's row
 * (the identifier texture's records, past the image), so an image holds the pages of as many views as
 * the raster drew: all those the frame's budget captures.
 * `classKeys` are the material classes the rows may hold, each once.
 */
export interface ImprintImage {
  readonly pages: readonly number[]
  /** The page table the identifiers name, a buffer of the engine's rows (`PageInfo`), and how many. */
  readonly rows: GPUBuffer
  readonly rowCount: number
  readonly classKeys: readonly number[]
}

/** A raster of the imprints' views. */
export interface ImprintRaster extends JoinedObject {
  /** Whether what it drew lacked clusters it asked the streaming for: what the imprints show is about to change. */
  asking(): boolean
  /** Whether the mesh of `placement` can be drawn now: the cut holds it, the raster is compiled. A
   *  placement that cannot waits; its pages are not made. */
  ready(placement: number): boolean
  /** What stopped the raster from compiling, none while it does or can. */
  readonly failure: unknown
  /**
   * Draws the pages `pages` — each with its view in `views`, at the same rank — into `targets` on
   * `encoder`, and returns the image drawn, which holds
   * the pages drawn; a page it could not draw is in none and is asked again. None where nothing was drawn.
   * What a budget cuts from a view — the rows' shared room, the descent's pages and nodes — is not drawn.
   */
  draw(
    encoder: GPUCommandEncoder,
    targets: CaptureTargets,
    pages: readonly CapturePage[],
    views: readonly ImprintView[],
  ): ImprintImage | undefined
  dispose(): void
}
