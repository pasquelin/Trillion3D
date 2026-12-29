/**
 * THE PROJECTION'S VIEW UNIFORM, WRITTEN (`projectionPass.ts`): its header from the camera — the
 * shifted view, its clip and their inverses, the depth and screen words — and each light's record.
 */
import { LIGHT_KIND } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import { NO_CONE } from '../../../../../../sdk-core/src/scene/light/fields.ts'
import { writeSplitDouble } from '../../../../../../math/src/float/splitDouble.ts'
import { invertMatrix4 } from '../../../../../../math/src/matrix/matrix4Inverse.ts'
import {
  copyMatrix4,
  multiplyMatrix4,
  negateColumnMatrix4,
  negateRowMatrix4,
} from '../../../../../../math/src/matrix/matrix4.ts'
import { matrixAtRenderOrigin } from '../../../../../../math/src/projection/renderOrigin.ts'
import { pagedShadowWriteDepthFromDeviceZ } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import {
  classicBiasWord,
  writeClassicView,
} from '../../../../lighting/shadows/classic/classicView.ts'
import {
  PAGED_SHADOW_PROJECTION_HEADER_WORDS,
  PAGED_SHADOW_PROJECTION_LIGHT_WORD,
  PAGED_SHADOW_PROJECTION_LIGHT_WORDS,
  PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS,
  PAGED_SHADOW_PROJECTION_VIEW_WORD,
  sunCount,
  pagedShadowEffectiveRays,
} from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import type { PagedShadowProjectionFrame, PagedShadowProjectionLight } from './projectionPass.ts'

type PagedShadowProjectionLightType = PagedShadowProjectionLight['type']

const KIND: Record<PagedShadowProjectionLightType, number> = {
  directional: LIGHT_KIND.directional,
  point: LIGHT_KIND.point,
  spot: LIGHT_KIND.spot,
  rect: LIGHT_KIND.rect,
}

const scratch = {
  view: new Float64Array(16),
  shiftedToView: new Float64Array(16),
  viewToClip: new Float64Array(16),
  shiftedToClip: new Float64Array(16),
  clipToShifted: new Float64Array(16),
  viewInverse: new Float64Array(16),
  shift: new Float64Array(3),
  /** The shift negated: the point `T(originShift)` takes to the world origin. */
  origin: new Float64Array(3),
}

/** The words of a view uniform's staging image, as floats, unsigned and signed integers. */
export interface ViewWords {
  f: Float32Array
  u: Uint32Array
  i: Int32Array
}

/** A light's position where it has none (a sun). */
const ORIGIN = [0, 0, 0] as const

/** What the view's header is written from (`PagedShadowProjectionFrame`). */
type ViewInputs = Pick<
  PagedShadowProjectionFrame,
  'width' | 'height' | 'camera' | 'frameIndex' | 'integrates' | 'trace' | 'classic'
>

/** The view's matrices into `scratch`: its inverse — the eye its translation (words 12-14) —, the
 *  origin shift, and the shifted-to-view, view-to-clip, shifted-to-clip matrices and its inverse. */
function viewMatrices(camera: ViewInputs['camera']) {
  const s = scratch
  copyMatrix4(s.view, camera.view)
  invertMatrix4(s.viewInverse, s.view)
  // The eye: the inverse view's translation (words 12-14).
  const eye = s.viewInverse,
    shift = s.shift
  for (let k = 0; k < 3; k++) {
    shift[k] = camera.originShift ? camera.originShift[k] : -eye[12 + k]
    s.origin[k] = -shift[k]
  }
  // shiftedToView = flipZ · view · T(originShift): the view at the render origin −shift, its z row
  // negated.
  matrixAtRenderOrigin(s.shiftedToView, s.view, s.origin)
  negateRowMatrix4(s.shiftedToView, s.shiftedToView, 2)
  // viewToClip = projection · flipZ: its z column negated.
  negateColumnMatrix4(s.viewToClip, camera.projection, 2)
  multiplyMatrix4(s.shiftedToClip, s.viewToClip, s.shiftedToView)
  invertMatrix4(s.clipToShifted, s.shiftedToClip)
}

/** The view's header from the matrices of `scratch` (`viewMatrices`), its light `count` included,
 *  the screen's words after it (`writeScreenWords`). */
function writeViewHeader(view: ViewWords, inputs: ViewInputs, count: number, suns: number) {
  const { f, u } = view,
    s = scratch,
    eye = s.viewInverse,
    shift = s.shift
  f.set(s.shiftedToClip, PAGED_SHADOW_PROJECTION_VIEW_WORD.shiftedToClip)
  f.set(s.shiftedToView, PAGED_SHADOW_PROJECTION_VIEW_WORD.shiftedToView)
  f.set(s.viewToClip, PAGED_SHADOW_PROJECTION_VIEW_WORD.viewToClip)
  f.set(s.clipToShifted, PAGED_SHADOW_PROJECTION_VIEW_WORD.clipToShifted)
  for (let k = 0; k < 3; k++)
    writeSplitDouble(
      f,
      PAGED_SHADOW_PROJECTION_VIEW_WORD.originShiftHigh + k,
      PAGED_SHADOW_PROJECTION_VIEW_WORD.originShiftLow + k,
      shift[k],
    )
  u[PAGED_SHADOW_PROJECTION_VIEW_WORD.frameIndex] = inputs.frameIndex >>> 0
  // The camera's kind as the engine knows it, never a matrix test M[3][3] < 1: the projection's
  // jitter (`taaRenderProjection`) leaves rows 2 and 3 as they are, but the same projection
  // scaled as a homogeneous matrix (×0.25: M[3][3] = 0.25 for an orthographic one) would fail it.
  const perspective = inputs.camera.perspective
  u[PAGED_SHADOW_PROJECTION_VIEW_WORD.isOrtho] = perspective ? 0 : 1
  for (let k = 0; k < 3; k++)
    f[PAGED_SHADOW_PROJECTION_VIEW_WORD.shiftedEye + k] = eye[12 + k] + shift[k]
  u[PAGED_SHADOW_PROJECTION_VIEW_WORD.lightCount] = count
  u[PAGED_SHADOW_PROJECTION_VIEW_WORD.sunCount] = suns
  // The view's forward axis: its +Z (row 2 of shiftedToView).
  f[PAGED_SHADOW_PROJECTION_VIEW_WORD.viewForward] = s.shiftedToView[2]
  f[PAGED_SHADOW_PROJECTION_VIEW_WORD.viewForward + 1] = s.shiftedToView[6]
  f[PAGED_SHADOW_PROJECTION_VIEW_WORD.viewForward + 2] = s.shiftedToView[10]
  pagedShadowWriteDepthFromDeviceZ(
    f,
    PAGED_SHADOW_PROJECTION_VIEW_WORD.depthFromDeviceZ,
    s.viewToClip,
    perspective,
  )
  writeScreenWords(view, inputs, s.viewToClip, perspective)
  u[PAGED_SHADOW_PROJECTION_VIEW_WORD.integrates] = inputs.integrates ? 1 : 0
  // The rays and steps of a sun's trace, then a local light's.
  const rays = PAGED_SHADOW_PROJECTION_VIEW_WORD.traceRays,
    trace = inputs.trace ?? PAGED_SHADOW_DEFAULT_SHADOWS
  u[rays] = pagedShadowEffectiveRays(trace.shadowRayCountDirectional, inputs.integrates)
  u[rays + 1] = pagedShadowEffectiveRays(trace.shadowRayCountLocal, inputs.integrates)
  u[rays + 2] = trace.shadowSamplesPerRayDirectional
  u[rays + 3] = trace.shadowSamplesPerRayLocal
  const { classic } = inputs
  if (classic) writeClassicView(f, PAGED_SHADOW_PROJECTION_VIEW_WORD.classic, classic)
}

/** The header's screen words (`screenRayScale` on) from view-to-clip `v2c`. */
function writeScreenWords(
  { f, i }: ViewWords,
  { width, height }: ViewInputs,
  v2c: Float64Array,
  perspective: boolean,
) {
  // The screen ray length multiplier (zero but where set) and the inverse tangent of the half field
  // of view along x (view-to-clip [0][0]); an orthographic view's are 1.
  const ray = PAGED_SHADOW_PROJECTION_VIEW_WORD.screenRayScale,
    inverse = PAGED_SHADOW_PROJECTION_VIEW_WORD.inverseHalfFovTangent
  if (perspective) {
    f[ray] = 1 / v2c[0]
    f[ray + 1] = 1 / v2c[5]
    f[inverse] = v2c[0]
  } else f[ray + 2] = f[ray + 3] = f[inverse] = 1
  const pixels = PAGED_SHADOW_PROJECTION_VIEW_WORD.viewPixels
  f[pixels] = width
  f[pixels + 1] = height
  f[pixels + 2] = 1 / width
  f[pixels + 3] = 1 / height
  // The projection rect: from (0, 0) (zero), its size.
  i[PAGED_SHADOW_PROJECTION_VIEW_WORD.projectionRect + 2] = width
  i[PAGED_SHADOW_PROJECTION_VIEW_WORD.projectionRect + 3] = height
}

/** One light's record at word `o`, its position shifted by `shift`. */
function writeLightRecord(
  { f, u, i }: ViewWords,
  o: number,
  light: PagedShadowProjectionLight,
  shift: Float64Array,
  classic: boolean,
) {
  const d = light.direction
  const p = light.type === 'directional' ? ORIGIN : light.position
  const L = PAGED_SHADOW_PROJECTION_LIGHT_WORD
  for (let k = 0; k < 3; k++) {
    f[o + L.shiftedPosition + k] = p[k] + shift[k]
    // The record's direction points towards the light.
    f[o + L.direction + k] = -d[k]
  }
  f[o + L.radius] = light.type === 'directional' ? 0 : light.radius
  // A classic shadow casts no soft ray, so the word of the source's size carries the light's two bias factors and its sharpening, packed (`classicBiasWord`, read by `classicTraceWgsl.ts`).
  if (classic)
    u[o + L.sourceWord] = classicBiasWord(
      light.shadowBias,
      light.shadowSlopeBias,
      light.shadowSharpen,
    )
  else f[o + L.sourceWord] = light.sourceRadius ?? 0
  // The cone's cosine as the lighting packs it: −2, which no direction's cosine reaches, off a spot.
  f[o + L.cosCone] = light.type === 'spot' ? Math.cos(light.coneAngle) : NO_CONE
  i[o + L.mapId] = light.mapId | 0
  u[o + L.kind] = KIND[light.type]
  i[o + L.firstPersonMapId] = light.firstPersonMapId ?? -1
}

/** Writes `PagedShadowProjectionView` for these inputs and the lights, the suns first into its staging words: its header
 *  and the lights' records, the shader reading no record past its light count; returns the bytes
 *  written. */
export function writePagedShadowProjectionView(
  view: ViewWords,
  inputs: ViewInputs,
  lights: readonly PagedShadowProjectionLight[],
) {
  const count = Math.min(lights.length, PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS),
    words = PAGED_SHADOW_PROJECTION_HEADER_WORDS + PAGED_SHADOW_PROJECTION_LIGHT_WORDS * count
  view.f.fill(0, 0, words)
  viewMatrices(inputs.camera)
  const suns = sunCount(lights, count)
  writeViewHeader(view, inputs, count, suns)
  for (let k = 0; k < count; k++)
    writeLightRecord(
      view,
      PAGED_SHADOW_PROJECTION_HEADER_WORDS + k * PAGED_SHADOW_PROJECTION_LIGHT_WORDS,
      lights[k],
      scratch.shift,
      inputs.classic !== undefined,
    )
  return 4 * words
}
