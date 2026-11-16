/**
 * THE ROWS THE CAPTURE WANTED, BACK: the descent counts every record it lists, those past the room of the rows
 * too (`imprintDescentWgsl.ts`, `IMPRINT_COUNT.rows`). A view past the room is drawn as far as the room went and its
 * page counts as captured, as the reference's capture does (`imprintRaster.ts`): holes in what the imprints show, with nothing
 * on the screen to say why. The engine says it once, with the numbers, and the pages are drawn again once, in the refresh's
 * smaller batches (`takeImprintRowsShort`). It copies no more after that.
 */
import type { WebgpuDiagnosticChannel } from '../../../diagnostic/events/frameEvents.ts'
import { REQUESTS_IN_FLIGHT } from '../../../geometry/residency/descentRequests.ts'
import { ownedReadbacks } from '../../../gpu/core/ownedReadback.ts'
import { IMPRINT_COUNT } from './imprintDescentWgsl.ts'

/** Where a session speaks. */
type Speaks = Pick<WebgpuDiagnosticChannel, 'engineDiagnostic'>

const counts = ownedReadbacks<
  { short: boolean; said: boolean },
  { readonly room: number; readonly diag: Speaks }
>(
  { label: 'imprint capture row count', bytes: 4, count: REQUESTS_IN_FLIGHT },
  () => ({ short: false, said: false }),
  (own, mapped, { room, diag }) => {
    const wanted = new Uint32Array(mapped)[0]!
    if (own.said || wanted <= room) return
    own.said = true
    own.short = true
    diag.engineDiagnostic(
      'imprint-capture-rows',
      `The imprints' capture wanted ${wanted} rows and holds room for ${room}: the views past them are drawn short`,
      { kind: 'warning', wanted, room },
    )
  },
)

/** The copy of the counter in `counted`, for a capture of `room` rows, once the capture's descent has counted. */
export function encodeImprintRowCount(
  { run, diag }: { readonly run: object; readonly diag: Speaks },
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  counted: GPUBuffer,
  room: number,
) {
  const own = counts.on(device, run)
  if (own.said) return
  const staging = own.ring.take({ room, diag }, 4)
  if (staging) encoder.copyBufferToBuffer(counted, IMPRINT_COUNT.rows * 4, staging, 0, 4)
}

/** Whether a capture was drawn short since the last time this was asked. */
export function takeImprintRowsShort(run: object) {
  const own = counts.peek(run)
  if (!own?.short) return false
  own.short = false
  return true
}

/** After the frame's submit: the copy maps. */
export const imprintRowCountSubmitted = (run: object) => void counts.submitted(run)

/** The image's encoder is never submitted: what it was to copy is read never. */
export const imprintRowCountDropped = (run: object) => void counts.dropped(run)

export const releaseImprintRowCount = (run: object) => void counts.dispose(run)
