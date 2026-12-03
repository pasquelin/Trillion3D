// The census's data: what a fact is read as — a label without its session tag, bytes and texts by a
// short hash, any value as canonical data (`stableOf`) — and what a record is. Read by every census
// fixture that reads a device's records or a record (`censusFacts`, `censusDifferences`,
// `censusDigest`, `census`, `censusOcclusion`).
import { createHash } from 'node:crypto'

/** The session tag a session's handle joins to a label (`gpu/core/sessionHandle.ts`). */
const SESSION_TAG = / ?@t3d:\d+/g

/** A label as the engine wrote it, its session tag left out. */
export const plainLabel = (label: string) => label.replace(SESSION_TAG, '')

/** Whether `value` is an object, a function's left out. */
export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** The label `value` carries, its session tag left out; `unlabelled` for none. */
export function labelOf(value: unknown) {
  const label = isObject(value) ? value.label : undefined
  return typeof label === 'string' && label ? plainLabel(label) : 'unlabelled'
}

/** The bytes `view` holds, where they sit. */
export const bytesOf = (view: ArrayBufferView) =>
  new Uint8Array(view.buffer, view.byteOffset, view.byteLength)

/** A short hash of a text or of bytes: twelve characters of its SHA-256. */
export const hashOf = (data: string | Uint8Array) =>
  createHash('sha256').update(data).digest('base64url').slice(0, 12)

/**
 * `value` as data a golden holds, its keys sorted: a shader module as the hash of its code, a texture,
 * a view of one and a buffer of the kit by their label, bytes by their hash, a function and a key
 * `drop` names left out. An object met again on its own path is a cycle, named so.
 */
export function stableOf(value: unknown, drop?: RegExp, path = new Set<object>()): unknown {
  if (typeof value === 'function') return undefined
  if (typeof value === 'bigint') return String(value)
  if (!isObject(value)) return value
  if (ArrayBuffer.isView(value)) return `bytes ${hashOf(bytesOf(value))}`
  if (value instanceof ArrayBuffer) return `bytes ${hashOf(new Uint8Array(value))}`
  if (typeof value.code === 'string' && typeof value.getCompilationInfo === 'function')
    return `module ${labelOf(value)} ${hashOf(value.code)}`
  if (Array.isArray(value.views) && typeof value.createView === 'function')
    return `texture ${labelOf(value)}`
  if (value.data instanceof Uint8Array && typeof value.usage === 'number')
    return `buffer ${labelOf(value)}`
  if (path.has(value)) return 'cycle'
  path.add(value)
  try {
    if (value instanceof Map) return stableOf([...value], drop, path)
    if (value instanceof Set) return stableOf([...value], drop, path)
    if (Array.isArray(value)) return value.map((item) => stableOf(item, drop, path) ?? null)
    const out: Record<string, unknown> = {}
    // A view of the kit holds its texture apart (`fakeResources.ts`): named by it.
    const viewed = Reflect.get(value, 'texture')
    if (isObject(viewed) && !Object.keys(value).includes('texture'))
      out.texture = `texture ${labelOf(viewed)}`
    for (const key of Object.keys(value).sort()) {
      if (drop?.test(key)) continue
      const item = stableOf(value[key], drop, path)
      if (item !== undefined) out[key] = item
    }
    return out
  } finally {
    path.delete(value)
  }
}

/** The hash of `value` as data (`stableOf`). */
export const hashOfData = (value: unknown) => hashOf(JSON.stringify(stableOf(value)) ?? 'undefined')

/** `value` as the census files hold it: its JSON read back, nothing undefined left. */
export const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value) ?? 'null')

/** Whether `value` is a record: an object, no list. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  isObject(value) && !Array.isArray(value)
