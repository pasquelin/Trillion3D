import { hideBacking, type FakeBuffer } from './fakeRecords.ts'
import { untag } from './fakeWebgpuDevice.ts'

/** The 32-bit words of `bytes`, where they sit in their buffer. */
export const words = (bytes: Uint8Array) =>
  new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)

/** The 32-bit floats of `bytes`, where they sit in their buffer. */
export const floats = (bytes: Uint8Array) =>
  new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)

/** A buffer's words as the vectors of `width` words a shader reads (`vec2u` doubles, `vec4u`
 *  records): reads and writes go to the words where they sit. */
export const vectors = (width: number, held: Uint32Array) =>
  new Proxy([] as number[][], {
    get(_, key) {
      if (key === 'length') return Math.floor(held.length / width)
      const at = typeof key === 'string' ? Number(key) : NaN
      return Number.isInteger(at)
        ? Array.from(held.subarray(at * width, at * width + width))
        : undefined
    },
    set(_, key, value: number[]) {
      held.set(value, Number(key) * width)
      return true
    },
  })

/** Lays `values` in `buffer`'s store from byte `offset` on, as a copy of the device would have:
 *  what the engine reads once its mapping lands. Bigints are 64-bit words, as timestamps. A test
 *  plants a readback here, never through `getMappedRange`, which a buffer not mapped refuses. */
export function plant(
  buffer: GPUBuffer | FakeBuffer,
  offset: number,
  values: ArrayBufferView | readonly bigint[],
) {
  const view = ArrayBuffer.isView(values) ? values : BigUint64Array.from(values)
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
  ;(buffer as unknown as FakeBuffer).data.set(bytes, offset)
}

/** A query set a test laid the GPU's values in (`stamp`). */
type StampedQuerySet = GPUQuerySet & { stamped?: BigUint64Array }

/** Lays `values` in `querySet`'s slots from `first` on, as the GPU writes its timestamps there: a
 *  resolve of the set then writes the slots it names at its offset (`resolveStamped`), so the code
 *  under test resolves, copies and reads them at its own ranges and offsets — a range resolved
 *  short leaves slots unwritten. A slot none laid holds zero. */
export function stamp(querySet: GPUQuerySet, first: number, values: readonly bigint[]) {
  const set = querySet as StampedQuerySet
  set.stamped ??= new BigUint64Array(set.count)
  set.stamped.set(values, first)
}

/** The write of a resolve of `count` slots of `querySet` from `first` into `destination` at byte
 *  `offset`, run when the device runs it: the slots a test laid (`stamp`); nothing for a set none
 *  laid in, whose destination a test plants itself (`plant`). Its range is the device's rules'
 *  (`checkResolve`), refused before the resolve is recorded. */
export function resolveStamped(
  querySet: GPUQuerySet,
  first: number,
  count: number,
  destination: GPUBuffer,
  offset: number,
) {
  const slots = (querySet as StampedQuerySet).stamped
  if (!slots) return () => {}
  const target = (destination as unknown as FakeBuffer).data
  const bytes = new Uint8Array(slots.buffer, first * 8, count * 8)
  return () => target.set(bytes, offset)
}

/** An entry of a bind group as a fake dispatch reads it: a buffer's binding, or a view's. */
export type BoundBuffer = { binding: number; resource: { buffer: { data: Uint8Array } } }

/** The resource a bind group's `entries` bind at `binding`. */
export const boundResource = (entries: readonly BoundBuffer[], binding: number) =>
  entries.find((entry) => entry.binding === binding)!.resource

/** The words of the buffer `entries` bind at `binding`, where they sit. */
export const boundWords = (entries: readonly BoundBuffer[], binding: number) =>
  words(boundResource(entries, binding).buffer.data)

/** A buffer's mapping: the range it maps, whether its writes reach the buffer at `unmap` (a
 *  `MAP_WRITE` mapping, or the creation's), and the ranges `getMappedRange` handed out of it. */
type Mapping = { from: number; to: number; writes: boolean; handed: [number, ArrayBuffer][] }

/** WebGPU's refusal of a mapping or of a mapped range, `why` its message. */
const refused = (why: string) => new DOMException(why, 'OperationError')

/** Why WebGPU refuses the range of `size` bytes at `offset` that a mapping (`mapAsync`) or a mapped
 *  range (`getMappedRange`) asks within `[from, to)`: an offset no multiple of 8, a size no multiple
 *  of 4, a byte outside; none where it takes it. */
function misplaced(offset: number, size: number, [from, to]: [number, number]) {
  if (offset % 8) return `offset ${offset} is not a multiple of 8`
  if (size % 4) return `size ${size} is not a multiple of 4`
  if (offset < from || offset + size > to) return `${offset}+${size} outside ${from}..${to}`
  return undefined
}

/** Why WebGPU refuses the range of `size` bytes at `offset` over the ranges `handed` already: one
 *  overlaps it; none where none does. */
const overlapping = (handed: Mapping['handed'], offset: number, size: number) =>
  handed.some(([at, range]) => offset < at + range.byteLength && at < offset + size)
    ? `${offset}+${size} overlaps a range handed`
    : undefined

/**
 * The buffers of `fakeDevice()`, which map as on a real device: mapping a destroyed buffer is a
 * validation error on the device (`OperationError`, counted by `destroyedMaps`); a mapping the
 * destruction cuts short rejects with `AbortError`; a mapping at an offset no multiple of 8, of a
 * size no multiple of 4 or past the buffer rejects with `OperationError`. A buffer is mapped once
 * its mapping lands (`mapAsync(mode, offset, size)`), or at its creation (`mappedAtCreation`):
 * `getMappedRange` hands a copy of the bytes it asks, and throws `OperationError` as a device does
 * where the buffer is not mapped, or the range has an offset no multiple of 8, a size no multiple of
 * 4, a byte outside the mapped range or one of a range already handed (`misplaced`,
 * `overlapping`). `unmap` writes back what a write mapping wrote there, then detaches every range
 * handed, as a device does: a reader that kept one reads nothing. A test lays a result the device
 * would have copied into a buffer in its store (`plant`). Every mapping settles with
 * `mapping`; `failMap` refuses every one but the explicit capture's. A destroyed buffer is the one
 * `destroyed` lists.
 */
export function fakeBuffers(
  destroyed: Array<{ label?: string }>,
  { mapping, failMap = false }: { mapping?: Promise<void>; failMap?: boolean },
) {
  const buffers: FakeBuffer[] = []
  let destroyedMaps = 0
  const gone = (buffer: FakeBuffer) => destroyed.includes(buffer)
  const createBuffer = ({ size, usage, label, mappedAtCreation }: GPUBufferDescriptor) => {
    let mapped: Mapping | undefined = mappedAtCreation
      ? { from: 0, to: size, writes: true, handed: [] }
      : undefined
    // Its bytes not enumerable: a failing assert on a buffer prints its label and size alone. The
    // members but the bytes named, so the object is not read as a whole buffer before they join.
    const buffer: FakeBuffer = hideBacking<Omit<FakeBuffer, 'data'>, 'data', Uint8Array>(
      {
        label: untag(label),
        size,
        usage,
        destroy: () => void destroyed.push(buffer),
        mapAsync: async (mode = GPUMapMode.READ, offset = 0, size?: number) => {
          if (gone(buffer)) {
            destroyedMaps++
            throw refused('destroyed')
          }
          const length = size ?? Math.max(0, buffer.size - offset)
          const why = misplaced(offset, length, [0, buffer.size])
          if (why) throw refused(why)
          if (failMap && buffer.label !== 'Trillion3D explicit capture')
            throw new Error('MAP_FAILED')
          await mapping
          if (gone(buffer)) throw new DOMException('destroyed while mapping', 'AbortError')
          const writes = (mode & GPUMapMode.WRITE) !== 0
          mapped = { from: offset, to: offset + length, writes, handed: [] }
        },
        getMappedRange: (offset = 0, size?: number) => {
          if (!mapped) throw refused('the buffer is not mapped')
          const length = size ?? Math.max(0, buffer.size - offset)
          const why =
            misplaced(offset, length, [mapped.from, mapped.to]) ??
            overlapping(mapped.handed, offset, length)
          if (why) throw refused(why)
          const range = buffer.data.slice(offset, offset + length).buffer
          mapped.handed.push([offset, range])
          return range
        },
        unmap: () => {
          for (const [at, range] of mapped?.handed ?? []) {
            if (mapped!.writes) buffer.data.set(new Uint8Array(range), at)
            structuredClone(range, { transfer: [range] })
          }
          mapped = undefined
        },
      },
      'data',
      new Uint8Array(size),
    )
    buffers.push(buffer)
    return buffer
  }
  return { buffers, createBuffer, destroyedMaps: () => destroyedMaps }
}
