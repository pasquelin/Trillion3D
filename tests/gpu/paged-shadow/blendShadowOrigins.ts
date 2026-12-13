// What the blended receiver's proof reads of the trace's inputs where the undenoised masks part (#1679, `blendShadowPage.ts`): the
// projection's view uniform as the engine last uploaded it in each open (`pagedShadow.projection.view`, its words caught at
// `writeBuffer`, no buffer copied), and from it, at each pixel, the noise's phase the rays are drawn by (`frameIndex`, with the pixel
// the blue noise is read at, the pixel itself) and the origin of the map's rays: the pixel's point (`pagedShadowPixelToShifted`: the view's
// `clipToShifted` over the pixel's centre and its depth), pushed along its normal by the normal bias (`pagedShadowReceiverOf`,
// `pagedShadowNormalOffsetLength` at the default `shadowNormalBias`, 0.5 mm a metre).
import { hookAfter, type Proto } from '../../../bench/dawn/page/hook.ts'
import { PAGED_SHADOW_PROJECTION_VIEW_WORD as W } from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/projection/projectionView.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/constants.ts'
import { wgslConstants } from '../../../packages/sdk-browser/src/materials/texture/shaderRule.fixture.ts'
import { SHADOW_MAP_RULES } from '../../../packages/sdk-core/src/contracts/shadowMapOptions.ts'
import { length3, transformProjectivePoint } from '../../../packages/math/src/vector/vector.ts'

/** The label of the projection's view uniform (`projectionStore.ts`), with the tag a session's handle adds to every label it
 *  makes (`sessionHandle.ts`, ` @t3d:N`). */
const VIEW = /^pagedShadow\.projection\.view( @t3d:\d+)?$/
/** The receiver's normal offset per metre of distance (the default `shadowNormalBias`, over a thousand, as `frameSetup.ts` sets
 *  it) and its floor, the engine's own. */
const NORMAL_BIAS = SHADOW_MAP_RULES.shadowNormalBias.default / 1000
const OFFSET_FLOOR = wgslConstants(PAGED_SHADOW_CONSTANTS_WGSL).PAGED_SHADOW_NORMAL_OFFSET_FLOOR

/** Follows the projection's view uniform `device` uploads while `follow` asks: `take()` gives its words as last written since
 *  `follow()`. */
export function followProjectionView(device: GPUDevice) {
  let on = false
  let buffer: GPUBuffer | undefined
  let bytes = new Uint8Array(0)
  let written = false
  hookAfter(device as unknown as Proto, 'createBuffer', (_self, [descriptor], made) => {
    if (!on) return
    const { label, size } = descriptor as GPUBufferDescriptor
    if (label && VIEW.test(label)) [buffer, bytes] = [made as GPUBuffer, new Uint8Array(size)]
  })
  hookAfter(device.queue as unknown as Proto, 'writeBuffer', (_self, args) => {
    const [target, at, data, offset = 0, size] = args as unknown as Parameters<
      GPUQueue['writeBuffer']
    >
    if (target !== buffer) return
    const view = ArrayBuffer.isView(data) ? data : new Uint8Array(data)
    const each = 'BYTES_PER_ELEMENT' in view ? (view.BYTES_PER_ELEMENT as number) : 1
    const start = view.byteOffset + offset * each
    const length = (size ?? view.byteLength / each - offset) * each
    bytes.set(new Uint8Array(view.buffer, start, length), at)
    written = true
  })
  const forget = (follow: boolean) => {
    ;[on, buffer, bytes, written] = [follow, undefined, new Uint8Array(0), false]
  }
  return {
    /** Forgets the view seen so far: the next `take` reads only a view the shots after this one made and wrote. */
    follow: () => forget(true),
    /** Follows nothing more, the view seen let go. */
    stop: () => forget(false),
    /** The view's words as last uploaded, as floats and as integers; throws where none was made and written since `follow()`. */
    take() {
      if (!buffer)
        throw new Error(`blendShadowOrigins: no buffer labelled ${VIEW} was made since follow()`)
      if (!written) throw new Error('blendShadowOrigins: the projection view was never written')
      const copy = bytes.slice()
      return { f: new Float32Array(copy.buffer), u: new Uint32Array(copy.buffer) }
    },
  }
}

/** The view's words a trace read, as `take` gives them. */
export type ViewWords = ReturnType<ReturnType<typeof followProjectionView>['take']>

/** At pixel `[x, y]` of depth `deviceZ` and normal `n`, in the open whose view is `view`: the noise's phase and the map rays' origin. */
export function traceInputs(view: ViewWords, [x, y]: number[], deviceZ: number, n: number[]) {
  const { f, u } = view
  const rect = [u[W.projectionRect] | 0, u[W.projectionRect + 1] | 0]
  const scale = [f[W.viewPixels + 2], f[W.viewPixels + 3]]
  const uv = [(x + 0.5 - rect[0]) * scale[0], (y + 0.5 - rect[1]) * scale[1]]
  const clipToShifted = f.subarray(W.clipToShifted, W.clipToShifted + 16)
  const point = transformProjectivePoint(
    [0, 0, 0],
    clipToShifted,
    uv[0] * 2 - 1,
    1 - uv[1] * 2,
    deviceZ,
  )
  const eye = [f[W.shiftedEye], f[W.shiftedEye + 1], f[W.shiftedEye + 2]]
  const distance = length3(point[0] - eye[0], point[1] - eye[1], point[2] - eye[2])
  const offset = Math.max(OFFSET_FLOOR, (NORMAL_BIAS * distance) / f[W.inverseHalfFovTangent])
  const origin = point.map((v, k) => Math.fround(v + n[k] * offset))
  if (!origin.every(Number.isFinite))
    throw new Error(
      `blendShadowOrigins: no origin at [${x}, ${y}] (depth ${deviceZ}, normal ${n}, offset ${offset})`,
    )
  return { frameIndex: u[W.frameIndex], origin }
}
