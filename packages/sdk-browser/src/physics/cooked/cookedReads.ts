import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { readCookedPhysics } from '../../../../sdk-core/src/physics/cooked.ts'
import type { SharedShape } from '../sharedShapes.ts'
import { cookedHref, type Model } from '../tiles/tilePlace.ts'
import { checked, optionalFile, retriableError } from '../../geometry/cluster/checked.ts'

/** The bytes of a cooked object — a tile, a hull, a soft body's settings — read as every cache
 *  file is (`checked`), until `signal` aborts. */
async function cookedBytes(href: string, signal: AbortSignal) {
  const response = await checked(href, signal)
  return new Uint8Array(await response.arrayBuffer())
}

/** The cooked physics beside `model`'s manifest (`physics.json`), until `signal` aborts; `null`
 *  for a model compiled before the cook, which has none. A file that is no JSON is refused as
 *  one of another format (`PHYSICS_FORMAT`, `details.lasting`): read again, it is the same. */
export async function cookedPhysics(model: Model, signal: AbortSignal) {
  const response = await optionalFile(cookedHref(model, 'physics.json'), signal)
  if (!response) return null
  const text = await response.text()
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    throw new EngineError('PHYSICS_FORMAT', 'physics.json is no JSON: recompile the model.', {
      lasting: true,
    })
  }
  return readCookedPhysics(file)
}

/** What a read of a refused object rejects with: its refusal, reported already. */
const REFUSED = new Error('A refused cooked object is not read again while it is held.')

/**
 * `shape`'s object, read once for every caller until it lands; a soft body's
 * settings kept as they land, while held. A failed read is reported once, to `failed`, its callers
 * only dropping it; asked again, but where it would fail again (`retriableError`: a 4xx, an address
 * cut off): refused while the shape is held.
 */
export function readShared(shape: SharedShape, failed: (error: EngineError) => void) {
  if (shape.refused) return Promise.reject(REFUSED)
  if (shape.read) return shape.read
  const abort = new AbortController()
  const read = cookedBytes(shape.url, abort.signal)
  /** Whether `read` is still `shape`'s: none let go of it, its last holder leaving. */
  const settled = () => {
    const current = !abort.signal.aborted && shape.read === read
    if (current) shape.read = shape.abort = null
    return current
  }
  read.then(
    (bytes) => {
      if (settled() && shape.kind === 'settings') shape.landed = bytes
    },
    (error) => {
      if (!settled()) return
      failed(error as EngineError)
      shape.refused = !retriableError(error)
    },
  )
  shape.read = read
  shape.abort = abort
  return read
}
