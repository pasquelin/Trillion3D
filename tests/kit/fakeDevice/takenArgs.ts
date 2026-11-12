import type { PassCommands } from './fakeRenderPass.ts'
import { CALLS } from './webgpuShapes.ts'
import { BYTES, KEPT, LIST, RECORD } from './webgpuTyping.ts'

// A call's arguments as a device takes them: WebGPU reads each dictionary and each list a call
// gives, member by member and item by item, at the call, and keeps the GPU objects they name, so
// a caller may write the same ones again for its next call. Each argument is taken by the shape
// WebGPU's typing gives its position (`webgpuShapes.ts`).

/** A shape, as `take` reads it. */
type AnyShape =
  typeof KEPT | typeof LIST | typeof BYTES | typeof RECORD | AnyTable | [AnyTable, string]
type AnyTable = { readonly [member: string]: AnyShape }

/** The shapes of each call's arguments (`CALLS`). */
const SHAPES: Readonly<Record<string, readonly AnyShape[]>> = CALLS

/**
 * `value` as a device takes it at a position of shape `shape`:
 * - a dictionary, copied by the members of its table, its class's getters read, each taken by
 *   its own shape — one absent or `undefined` left out, as WebIDL leaves it;
 * - a union's value, that dictionary when it holds the member that tells it, kept otherwise;
 * - a sequence, copied, each item taken alike, an `undefined` one `null` as WebIDL converts it;
 *   a typed one sliced at `LIST`, read as the sequence it holds at a dictionary's position, kept
 *   at `BYTES`, where the call copies the window it reads;
 * - a `RECORD`, copied; a GPU object or a scalar, kept.
 */
function take(value: unknown, shape: AnyShape): unknown {
  if (typeof value !== 'object' || value === null) return value
  if (typeof shape === 'string' && ArrayBuffer.isView(value))
    return shape === LIST ? (value as Uint32Array).slice() : value
  if (Symbol.iterator in value) {
    const items: unknown[] = []
    for (const item of value as Iterable<unknown>) items.push(take(item ?? null, shape))
    return items
  }
  if (typeof shape === 'string') return shape === RECORD ? { ...value } : value
  const members = Array.isArray(shape) ? (shape[1] in value ? shape[0] : undefined) : shape
  if (!members) return value
  const copy: Record<string, unknown> = {}
  for (const name in members) {
    const held = (value as Record<string, unknown>)[name]
    if (held !== undefined) copy[name] = take(held, members[name])
  }
  return copy
}

/** A shape with no dictionary, record or list of numbers to copy: a call that nothing records
 *  reads such a value as given. */
const plain = (shape: AnyShape) => shape === KEPT || shape === BYTES

/** The shapes of the arguments of `call`, its entry of `CALLS`; a call with none is refused. */
function shapesOf(call: string) {
  if (!Object.hasOwn(SHAPES, call))
    throw new TypeError(`${call} has no entry in CALLS (webgpuShapes.ts)`)
  return SHAPES[call]
}

/**
 * `calls` with each call of it taking its arguments as a device takes them (`take`, by the shapes
 * of its entry, read once here), recorded so in `commands` when given, then run with them. A call
 * with nothing to copy is left as it is when nothing records it; one that would record bytes,
 * which `take` does not copy, is refused. An object's symbol members, and those that are no
 * function, are no calls.
 */
export function taking<P extends object>(calls: P, commands?: PassCommands) {
  const target = calls as Record<string, unknown>
  for (const [name, run] of Object.entries(target)) {
    if (typeof run !== 'function') continue
    const shapes = shapesOf(name)
    if (commands && shapes.includes(BYTES))
      throw new TypeError(`${name} would record bytes the kit does not copy`)
    if (!commands && shapes.every(plain)) continue
    target[name] = (...args: unknown[]): unknown => {
      for (let i = 0; i < args.length; i++) args[i] = take(args[i], shapes[i] ?? KEPT)
      commands?.push([name, args])
      return run(...args)
    }
  }
  return calls
}

/** The taker of the descriptor `call` is given, by its entry (`take`), read once here; a call with
 *  no entry is refused (`shapesOf`). */
export function descriptorTaker(call: string) {
  const shape = shapesOf(call)[0]
  return <T>(descriptor: T) => take(descriptor, shape) as T
}
