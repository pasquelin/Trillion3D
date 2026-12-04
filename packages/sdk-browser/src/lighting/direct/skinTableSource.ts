import {
  SKIN_TABLE_FILE_BYTES,
  skinTableWords,
} from '../../../../sdk-core/src/lighting/skinTable.ts'
import { shippedBytes, sourceBytes, type ByteSource } from '../../geometry/cluster/shippedBytes.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { wantsPixelModels } from '../../materials/surface/subsurface.ts'
import { LIGHT_BUFFER_AT } from '../../frame/backend/state/lightBufferLayout.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/**
 * THE PREINTEGRATED SKIN TABLE, as the file it ships in (`skinTable.ts`): read
 * once, when a scene holds a surface that may wear the skin model, and written into the light buffer
 * (`LIGHT_BUFFER_AT.skin`), where the lighting reads it. Until it is there the table reads zero: a skin
 * transmits no light. The host may supply the bytes — Node cannot follow a file URL with `fetch`.
 */
let pending: Promise<Uint32Array> | undefined
let loaded: Uint32Array | undefined

/** The file as a page fetches it: beside the module, by its URL; its copy as code where the page's
 *  policy refuses that fetch (`shippedBytes`). */
const resource = () =>
  shippedBytes(new URL('./skinTable.bin', import.meta.url).href, {
    copy: new URL('./skinTable.bin.js', import.meta.url).href,
  })

/** The table's words, read once for the page; a failed read is asked again at the next call. */
function skinTableLoaded(source: ByteSource = resource): Promise<Uint32Array> {
  pending ??= (async () => {
    const bytes = await sourceBytes(source)
    if (bytes.length !== SKIN_TABLE_FILE_BYTES)
      throw new RangeError(
        `the skin table holds ${bytes.length} bytes, not ${SKIN_TABLE_FILE_BYTES}`,
      )
    return (loaded = skinTableWords(bytes))
  })().catch((error: unknown) => {
    pending = undefined
    throw error
  })
  return pending
}

const written = new WeakSet<GPUBuffer>()
/** The sessions that asked the table: each asks once. */
const askedBy = new WeakSet<object>()

/** @internal The table asked for the session `asker`, once: its image drawn again when the table lands, a
 *  still one included, whichever session's read brings it; a read that fails is said once, the
 *  session drawing without it, and a later session asks it again. */
export function askSkinTable(
  asker: Pick<WebgpuPagesRuntime, 'run' | 'diag'>,
  source: ByteSource = resource,
) {
  if (askedBy.has(asker)) return
  askedBy.add(asker)
  const { gate } = asker.run,
    { diag } = asker
  skinTableLoaded(source).then(
    () => gate.resourcesChanged(CAUSE.skinTable),
    (error: unknown) =>
      diag.engineDiagnostic('skin-table-unreadable', 'The skin table could not be read', {
        reason: String(error),
      }),
  )
}

/** At a frame's end of lights: the table written into the light buffer `buffer` once, if a surface
 *  may wear the skin model — asked for the session the first frame it is wanted (`askSkinTable`). */
export function followSkinTable(rt: WebgpuPagesRuntime, device: GPUDevice, buffer: GPUBuffer) {
  if (written.has(buffer) || !wantsPixelModels(rt)) return
  if (!loaded) return askSkinTable(rt)
  device.queue.writeBuffer(buffer, LIGHT_BUFFER_AT.skin, loaded as Uint32Array<ArrayBuffer>)
  written.add(buffer)
}
