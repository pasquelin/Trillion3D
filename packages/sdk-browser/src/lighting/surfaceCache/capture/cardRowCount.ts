/**
 * THE ROWS THE CAPTURE WANTED, BACK: the descent counts every record it lists, those past the room of the rows
 * too (`cardDescentWgsl.ts`, `CARD_COUNT.rows`). A view past the room is drawn as far as the room went and its
 * page counts as captured, as the reference's capture does (`cardRaster.ts`): holes in what the cards show, with nothing
 * on the screen to say why. The engine says it once, with the numbers, and the pages are drawn again once, in the refresh's
 * smaller batches (`takeCardRowsShort`). It copies no more after that.
 */
import type { WebgpuDiagnosticChannel } from '../../../diagnostic/events/frameEvents.ts'
import { REQUESTS_IN_FLIGHT } from '../../../geometry/residency/descentRequests.ts'
import { ownedReadbacks } from '../../../gpu/core/ownedReadback.ts'
import { CARD_COUNT } from './cardDescentWgsl.ts'

/** Where a session speaks. */
type Speaks = Pick<WebgpuDiagnosticChannel, 'engineDiagnostic'>

const counts = ownedReadbacks<
  { short: boolean; said: boolean },
  { readonly room: number; readonly diag: Speaks }
>(
  { label: 'card capture row count', bytes: 4, count: REQUESTS_IN_FLIGHT },
  () => ({ short: false, said: false }),
  (own, mapped, { room, diag }) => {
    const wanted = new Uint32Array(mapped)[0]!
    if (own.said || wanted <= room) return
    own.said = true
    own.short = true
    diag.engineDiagnostic(
      'card-capture-rows',
      `The cards' capture wanted ${wanted} rows and holds room for ${room}: the views past them are drawn short`,
      { kind: 'warning', wanted, room },
    )
  },
)

/** The copy of the counter in `counted`, for a capture of `room` rows, once the capture's descent has counted. */
export function encodeCardRowCount(
  { run, diag }: { readonly run: object; readonly diag: Speaks },
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  counted: GPUBuffer,
  room: number,
) {
  const own = counts.on(device, run)
  if (own.said) return
  const staging = own.ring.take({ room, diag }, 4)
  if (staging) encoder.copyBufferToBuffer(counted, CARD_COUNT.rows * 4, staging, 0, 4)
}

/** Whether a capture was drawn short since the last time this was asked. */
export function takeCardRowsShort(run: object) {
  const own = counts.peek(run)
  if (!own?.short) return false
  own.short = false
  return true
}

/** After the frame's submit: the copy maps. */
export const cardRowCountSubmitted = (run: object) => void counts.submitted(run)

/** The image's encoder is never submitted: what it was to copy is read never. */
export const cardRowCountDropped = (run: object) => void counts.peek(run)?.ring.dropped()

export const releaseCardRowCount = (run: object) => void counts.dispose(run)
