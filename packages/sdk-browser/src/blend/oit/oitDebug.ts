import type { WebgpuPagesCore, WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { ownedReadbacks } from '../../gpu/core/ownedReadback.ts'
import {
  OIT_PASS_SEPARATE,
  readOrderIndependentTranslucencySetting as read,
} from '../../../../sdk-core/src/contracts/orderIndependentTranslucencyOptions.ts'
import { layersSize } from '../reducedView.ts'
import { unpackLightWord } from '../../gpu/core/smallFloat.ts'
import { OIT_DEBUG_WORDS, OIT_NO_CURSOR, oitDebugOffset } from './oitLayout.ts'
import type { OitBuffers } from '../../modules/sortedTranslucency/oitResources.ts'
import { instrumentsRuns } from '../../modules/instruments/world/engine.ts'

const READBACKS = 2

/** The samples of one pixel as the GPU holds them. */
export interface OitPixelFigures {
  readonly count: number
  readonly samples: readonly {
    readonly depth: number
    readonly colour: readonly number[]
    readonly trans: readonly number[]
  }[]
}

/** @internal The bytes copied for a pixel: the figures the combination wrote (`oitLayout.ts`). */
export const OIT_PIXEL_BYTES = OIT_DEBUG_WORDS * 4

/** @internal Reads the words copied for a pixel keeping `samples` fragments at most (`OIT_PIXEL_BYTES`): the fragments kept, the count that reached the pixel (shown as the reference stores it, held to `samples`), then each kept fragment's three words. */
export function readOitPixel(words: Uint32Array, samples: number): OitPixelFigures {
  const count = Math.min(words[1]!, samples)
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  const held = Math.min(words[0]!, samples)
  return {
    count,
    samples: Array.from({ length: held }, (_, k) => {
      const at = 2 + k * 3
      return {
        // The depth is stored negated, so that the smaller is the nearer.
        depth: -floats[at]!,
        colour: unpackLightWord(words[at + 1]!),
        trans: unpackLightWord(words[at + 2]!),
      }
    }),
  }
}

/** What the sorted pass copied of the cursor's pixel for the figures' view, kept by the session
 *  (`oitDebugFigures`). */
interface OitDebugState {
  figures?: OitPixelFigures
  samples: number
  /** Whether this image's sorted pass copied the figures (a draw of the image that encoded layers): the figures are written over the image only then. */
  taken: boolean
}
const readbacks = ownedReadbacks<OitDebugState>(
  { label: 'oit.pixel', bytes: OIT_PIXEL_BYTES, count: READBACKS },
  () => ({ samples: 0, taken: false }),
  (state, mapped, samples) => {
    state.figures = readOitPixel(new Uint32Array(mapped), samples)
  },
)

/** The pixel whose figures are written, none where the cursor is out of the view (the cursor must lie inside it, off its first row and column and its last). */
export function oitDebugCursor(rt: WebgpuPagesRuntime): [number, number] | undefined {
  const [width, height] = rt.gpu.targetSize
  const x = read(rt, 'oitDebugCursorX'),
    y = read(rt, 'oitDebugCursorY')
  return x > 0 && y > 0 && x < width - 1 && y < height - 1 ? [x, y] : undefined
}

/** Whether the debug figures are asked for the separate translucency, which every layer of the engine is drawn in: read by the sorted pass, which
 *  copies them, by their view over the image (`oitDebugView.ts`) and by the debug views' row, which fetches that view's code
 *  (`../../modules/instruments/wanted.ts`); none while the instruments module is off (`instrumentsRuns`), the copy then let go. */
export const oitDebugAsked = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  instrumentsRuns(rt.context) && read(rt, 'oitDebug') === OIT_PASS_SEPARATE

/** The word of the pixel whose figures the combination writes (the pixel index in the size the layers are drawn at, the cursor's place scaled to it
 *  where the layers are smaller than the image), `OIT_NO_CURSOR` where the debug is off or the cursor is out of the view. */
export function oitCursorWord(rt: WebgpuPagesRuntime) {
  const pixel = oitDebugAsked(rt) ? oitDebugCursor(rt) : undefined
  if (!pixel) return OIT_NO_CURSOR
  const { gpu } = rt,
    [width, height] = layersSize(gpu)
  const x = Math.min(width - 1, Math.trunc((pixel[0] * width) / gpu.targetSize[0])),
    y = Math.min(height - 1, Math.trunc((pixel[1] * height) / gpu.targetSize[1]))
  return y * width + x
}

/**
 * After a draw composed its fragments: the copy of the figures of the cursor's pixel to a staging buffer, read a few images late. Taken once an
 * image, by the first draw that sorted layers: the reference writes the figures of the one pass that matches the pass asked.
 */
export function copyOitPixel(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  { pool, pixels, nodes, samples, low }: OitBuffers,
  cursor: number,
) {
  if (!oitDebugAsked(rt)) return void disposeOitDebug(rt)
  if (cursor === OIT_NO_CURSOR) return
  const state = readbacks.of(device, rt)
  if (state.taken) return
  const staging = state.ring.take(samples, OIT_PIXEL_BYTES)
  if (!staging) return
  encoder.copyBufferToBuffer(
    pool,
    oitDebugOffset(pixels, samples, low, nodes),
    staging,
    0,
    OIT_PIXEL_BYTES,
  )
  state.samples = samples
  state.taken = true
}

/** The figures the sorted pass copied for the session `rt` (`copyOitPixel`), none before its first
 *  copy: what their view over the image writes (`oitDebugView.ts`). */
export const oitDebugFigures = (rt: WebgpuPagesCore) => readbacks.peek(rt)

/** After the frame's submit: the copy of the figures of the pixel maps. */
export function oitDebugSubmitted(rt: WebgpuPagesCore) {
  readbacks.submitted(rt)
}

/** Gives the figures' readback back: its ring of staging buffers. Whether it held one. */
export const disposeOitDebug = (rt: WebgpuPagesCore) => !!readbacks.dispose(rt)
