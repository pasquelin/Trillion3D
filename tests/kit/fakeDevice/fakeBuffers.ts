import type { FakeBuffer } from './fakeRecords.ts'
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

/**
 * The buffers of `fakeDevice()`, which map as on a real device: mapping a destroyed buffer is a
 * validation error on the device (`OperationError`, counted by `destroyedMaps`); a mapping the
 * destruction cuts short rejects with `AbortError`. A buffer is mapped once its mapping lands
 * (`mapAsync(mode, offset, size)`), or at its creation (`mappedAtCreation`): `getMappedRange` hands
 * a copy of the bytes it asks, which must lie in the mapped range (`OperationError` otherwise), and
 * `unmap` writes back what a write mapping wrote there, then detaches every range handed, as a
 * device does: a reader that kept one reads nothing. A buffer not mapped hands its whole store, in
 * place: the fake's writers fill it so before a flush. Every mapping settles with `mapping`; `failMap` refuses every one but the
 * explicit capture's. A destroyed buffer is the one `destroyed` lists.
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
    const buffer: FakeBuffer = {
      label: untag(label),
      size,
      usage,
      data: new Uint8Array(size),
      destroy: () => void destroyed.push(buffer),
      mapAsync: async (mode = GPUMapMode.READ, offset = 0, size?: number) => {
        if (gone(buffer)) {
          destroyedMaps++
          throw new DOMException('destroyed', 'OperationError')
        }
        if (failMap && buffer.label !== 'Trillion3D explicit capture') throw new Error('MAP_FAILED')
        await mapping
        if (gone(buffer)) throw new DOMException('destroyed while mapping', 'AbortError')
        const to = offset + (size ?? buffer.size - offset)
        mapped = { from: offset, to, writes: (mode & GPUMapMode.WRITE) !== 0, handed: [] }
      },
      getMappedRange: (offset = 0, size?: number) => {
        if (!mapped) return buffer.data.buffer as ArrayBuffer
        const end = offset + (size ?? buffer.size - offset)
        if (offset < mapped.from || end > mapped.to)
          throw new DOMException('range outside the mapped range', 'OperationError')
        const range = buffer.data.slice(offset, end).buffer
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
    }
    buffers.push(buffer)
    return buffer
  }
  return { buffers, createBuffer, destroyedMaps: () => destroyedMaps }
}
