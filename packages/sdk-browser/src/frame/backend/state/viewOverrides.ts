import type { DiagnosticMode } from '../../../../../sdk-core/src/diagnostic/views.ts'

/**
 * THE RENDER OVERRIDES OF A VIEW: what a view drawn for a capture turns off or forces, one field
 * for each switch, read by the passes it concerns through `rt.views.active.overrides`. The main
 * view and every view drawn for the page hold `NO_OVERRIDES`, every field at its neutral value:
 * its passes read it as one boolean on the CPU, and no shader of the main path reads a word of it
 * (the surface rewrite below is a pass of its own, encoded only for a view that asks for it).
 *
 * - `skyLighting`: the sky light lights the view; off, its colour is black
 *   (`skyLightColor`'s `skyLighting`, `../../../modules/sky/skyLight/read.ts`);
 * - `lighting`: the declared lights, the probes, the reflections and the ambient occlusion light
 *   the view; off, the lit image holds only what the surfaces emit (`lit` and `encodeDirectLights`);
 * - `reflections`: the scene's reflections are traced for the view (and, with `lighting`, lit by
 *   it); off, none is;
 * - `environment`: called where the view's reflections would be traced, to write what its surfaces reflect without a ray into the reflection
 *   target (a mirrored view's: the sky light and the cube captures, `modules/planarReflections/environment.ts`); given only with `reflections`
 *   off; none, a view that traces nothing reflects nothing;
 * - `roughness`: the surface roughness becomes `saturate(r) * range + min` before any light reads it;
 *   none, the roughness as the material gives it;
 * - `diffuse`, `specular`: `colour * w + xyz` on the diffuse colour and on the specular one; none,
 *   the surface's own. The specular colour is no texel of this engine's surfaces: a specular
 *   override of zero removes the reflections (`reflects`), and no other value is read;
 * - `particles`, `lightShafts`, `lightPatterns`: the particle pools, the light shafts and the
 *   light patterns are drawn; `post`: the effects, the exposure, the finishing, the composition
 *   and the temporal pass are run, off the lit image is the view's output (`readLit`);
 * - `staticSceneOnly`: only what has static lighting is drawn (no surface of this engine has);
 * - `lodScale`: the factor the cut's screen-space tolerance is divided by, to ask more detail;
 * - `cubeCapture`: the view is a capture of the scene that lights it (the sky light's captured
 *   scene), not a view of the page; the height fog then shows by its `inCubeCaptures` and not by
 *   its `inMainView` (`../../render/fogView.ts`);
 * - `skyMeshCapture`: the view is a face of the sky meshes' capture (`encodeSkyMeshes.ts`): its image is the scene's sky surfaces alone, drawn through
 *   the blend pass's plan with no lighting, shadow, fog, sky, cloud nor effect, and with a depth buffer where `depthBuffer` says so
 *   (`encodeSkyMeshFace.ts`); none, the view is not one;
 * - `beauty`: the view is drawn as the scene is, whatever diagnostic view the world shows (the
 *   explorer's surface capture): `run.diagnostic` is `'beauty'` while it is drawn, written as the
 *   view is switched in and out (`followDrawnDiagnostic`), the world's mode untouched; none, the
 *   world's mode. Read at the switch: a view is made with it, never given it in place;
 * - `markedDepthCapture`: the view is the marked depth's (`frame/render/encodeMarkedDepth.ts`): it draws only the objects that ask for the marked
 *   depth, `hidden` the roots of the others it leaves out of its cut, and its image is the visibility of those objects alone, which `emit` writes into the
 *   marked depth targets (`encodeMarkedDepthView`); none, the view is not one;
 * - `jitter`: the sub-pixel jitter the view's image is drawn with, lent by its owner — the main view's for the marked depth's view
 *   (`markedDepthTemporalAAJitter`), a sample's offset for the main view during a reference capture (`frame/reference/referenceStand.ts`) —, in
 *   the pixels of `grid` (zero: none, the view steady), `matrix` the view-projection it shifts: what the render matrices read in the place of the
 *   temporal pass's own (`taaRenderMatrix`, `taaRenderProjection`, `taaRenderJitter`), the engine camera untouched. Written by the owner before
 *   each image;
 * - `mean`: the mean of a reference capture's samples, lent to the main view while they draw (`frame/reference/referenceMean.ts`): each
 *   image's lit light is added to it and its passes after the temporal pass — exposure, bloom, tone curve, the whole display — read the mean,
 *   the exposure and the pre-exposure kept as the samples began (`encodeExposure`, `beginPreExposure`); none, the view's own;
 * - `readLit`: handed the encoder and the lit image (linear HDR, before exposure and any effect)
 *   of every image the view draws, ahead of the lit image's turn (`adoptLitImage`).
 */
export interface ViewOverrides {
  readonly skyLighting: boolean
  readonly lighting: boolean
  readonly reflections: boolean
  readonly environment?: (encoder: GPUCommandEncoder) => void
  readonly roughness?: { readonly min: number; readonly range: number }
  readonly diffuse?: readonly [number, number, number, number]
  readonly specular?: readonly [number, number, number, number]
  readonly particles: boolean
  readonly lightShafts: boolean
  readonly lightPatterns: boolean
  readonly post: boolean
  readonly staticSceneOnly: boolean
  readonly lodScale: number
  readonly cubeCapture: boolean
  readonly beauty?: boolean
  readonly skyMeshCapture?: { readonly depthBuffer: boolean; readonly empty: () => void }
  readonly markedDepthCapture?: {
    /** The ranks of the roots the view does not draw, those of the objects that do not ask for the marked depth. */
    readonly hidden: (viewed: readonly number[]) => readonly number[]
    /** Encodes the emission into the marked depth targets once the visibility is drawn (`drawn`), else the targets cleared. */
    readonly emit: (encoder: GPUCommandEncoder, drawn: boolean) => void
  }
  readonly jitter?: LentJitter
  readonly mean?: LentMean
  readonly readLit?: LitReader
}

/** A mean a view's owner lends its image (`ViewOverrides.mean`): `add` sums the lit image `lit` into it, the frame's
 *  encoder `encoder`, and gives the mean of what it summed, which the image's passes after the temporal pass read in
 *  the lit image's place. */
export interface LentMean {
  add(encoder: GPUCommandEncoder, lit: GPUTextureView): GPUTextureView
}

/** A jitter a view's owner lends its image (`ViewOverrides.jitter`): `offset` in the pixels of `grid`, none while `grid` is zero, and
 *  `matrix` the view-projection it shifts, written at each image. */
export interface LentJitter {
  readonly offset: Float64Array
  readonly grid: Float64Array
  readonly matrix: Float64Array
}

/** A lent jitter at rest: no offset, a zero grid. */
export const createLentJitter = (): LentJitter => ({
  offset: new Float64Array(2),
  grid: new Float64Array(2),
  matrix: new Float64Array(16),
})

/** What reads the lit image of a view: its encoder, the image's view (level 0 of the HDR target),
 *  the size drawn in it, of the target allocated, and the view's depth. */
type LitReader = (
  encoder: GPUCommandEncoder,
  lit: GPUTextureView,
  drawn: readonly number[],
  allocated: readonly number[],
  depth: GPUTextureView | undefined,
) => void

/** The overrides of a view that overrides nothing. */
export const NO_OVERRIDES: ViewOverrides = Object.freeze({
  skyLighting: true,
  lighting: true,
  reflections: true,
  particles: true,
  lightShafts: true,
  lightPatterns: true,
  post: true,
  staticSceneOnly: false,
  lodScale: 1,
  cubeCapture: false,
})

/** The overrides of a view drawn as the scene is, whatever the world's diagnostic view (`beauty`). */
export const BEAUTY_OVERRIDES: ViewOverrides = Object.freeze({ ...NO_OVERRIDES, beauty: true })

/** The modes a run holds: the drawn view's (`diagnostic`, read by every pass) and the world's. */
type DiagnosticModes = { diagnostic: DiagnosticMode; shownDiagnostic: DiagnosticMode }

/** The drawn view's mode as a view of overrides `to` takes the place of one of `from`
 *  (`useWebgpuView`): the beauty in a view that asks it (`beauty`), the world's
 *  (`shownDiagnostic`) as such a view is left; between two views of no beauty it holds the world's
 *  already. A plain field, so that every pass reads it as any of the run's: a capture of the beauty
 *  writes nothing the world shows, and a mode the world sets while it draws is never undone. */
export function followDrawnDiagnostic(
  run: DiagnosticModes,
  from: ViewOverrides,
  to: ViewOverrides,
) {
  if (!from.beauty === !to.beauty) return
  run.diagnostic = to.beauty ? 'beauty' : run.shownDiagnostic
}

/** The world shows `mode` (`Engine.setDiagnostic`): its mode, and the drawn view's where the view
 *  drawn now (overrides `drawn`) asks no beauty — a capture of the beauty takes it as it lets its
 *  view go (`followDrawnDiagnostic`). False where the world shows it already. */
export function showDiagnostic(run: DiagnosticModes, drawn: ViewOverrides, mode: DiagnosticMode) {
  if (run.shownDiagnostic === mode) return false
  run.shownDiagnostic = mode
  if (!drawn.beauty) run.diagnostic = mode
  return true
}

/** Whether the view rewrites its surfaces' roughness or diffuse colour (`encodeSurfaceRewrite`). */
export const rewritesSurfaces = (o: ViewOverrides) => !!o.roughness || !!o.diffuse

const isZero = (v: readonly number[] | undefined) => !!v && v.every((x) => x === 0)

/** Whether the view draws no light, whatever the scene's is doing: a face of the sky meshes' capture, the
 *  marked depth's. It neither waits for that work nor is drawn again for it (`../../loop/unsettled.ts`,
 *  `../../loop/everyImage.ts`). */
export const drawsNoLight = (o: ViewOverrides) => !!o.skyMeshCapture || !!o.markedDepthCapture

/** Whether the view's surfaces reflect: it is lit, traces reflections, and its specular colour is
 *  not forced to zero. */
export const reflects = (o: ViewOverrides) => o.lighting && o.reflections && !isZero(o.specular)
