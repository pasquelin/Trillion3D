import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { readCookedPhysics } from '../../../../sdk-core/src/physics/cooked.ts'
import type { SharedShape } from '../sharedShapes.ts'
import { cookedHref, type Model } from '../tiles/tilePlace.ts'
import { checked, fileOrAbsence, retriableError } from '../../geometry/cluster/checked.ts'

/** The bytes of a cooked object — a tile, a hull, a soft body's settings — read as every cache
 *  file is (`checked`), until `signal` aborts. */
async function cookedBytes(href: string, signal: AbortSignal) {
  const response = await checked(href, signal)
  return new Uint8Array(await response.arrayBuffer())
}

/** The cooked physics beside `model`'s manifest (`physics.json`), until `signal` aborts; its
 *  `Absence` for a model compiled before the cook, which has none — a 404 —, or where a store
 *  hides it — a 403, an expired signature among them, which may pass. A file that is no JSON is
 *  refused by name (`PHYSICS_FORMAT`), naming the status and the type of what came: one said JSON
 *  is the same read again (`details.lasting`); another — a page served in its place, a site's
 *  rewrite, a portal — may pass. */
export async function cookedPhysics(model: Model, signal: AbortSignal) {
  const response = await fileOrAbsence(cookedHref(model, 'physics.json'), signal)
  if ('absent' in response) return response
  const text = await response.text()
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    const type = response.headers.get('content-type') ?? 'none'
    const json = /\bjson\b/i.test(type)
    throw new EngineError(
      'PHYSICS_FORMAT',
      `physics.json came as no JSON (status ${response.status}, content-type ${type}): ` +
        (json ? 'recompile the model.' : 'its address served something else; check the server.'),
      { status: response.status, contentType: type, ...(json && { lasting: true }) },
    )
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
