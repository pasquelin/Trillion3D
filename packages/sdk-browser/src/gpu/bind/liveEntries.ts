const none = () => undefined

// Each live object below is a class's: its readers held in its fields, its getters on its
// prototype. An object literal holding a getter, or one given its getters one by one, is made a
// dictionary by V8, every read of it a lookup by name; a class's instance keeps fast properties.

/** A buffer binding read live: its buffer, offset and size resolved from their owners when read. */
class LiveBuffer implements GPUBufferBinding {
  readonly #buffer: () => GPUBuffer | undefined
  readonly #offset: () => number | undefined
  readonly #size: () => number | undefined
  constructor(
    buffer: () => GPUBuffer | undefined,
    offset: () => number | undefined,
    size: () => number | undefined,
  ) {
    this.#buffer = buffer
    this.#offset = offset
    this.#size = size
  }
  get buffer() {
    return this.#buffer()!
  }
  get offset() {
    return this.#offset()
  }
  get size() {
    return this.#size()
  }
}

/** A bind group entry whose resource is read live from its owner. */
class LiveEntry implements GPUBindGroupEntry {
  readonly binding: number
  readonly #resource: () => GPUBindingResource | undefined
  constructor(binding: number, resource: () => GPUBindingResource | undefined) {
    this.binding = binding
    this.#resource = resource
  }
  get resource() {
    return this.#resource()!
  }
}

/** A buffer binding read live: its buffer, offset and size resolved from their owners when read,
 *  its readers allocated once. */
export const liveBuffer = (
  buffer: () => GPUBuffer | undefined,
  offset: () => number | undefined = none,
  size: () => number | undefined = none,
): GPUBufferBinding => new LiveBuffer(buffer, offset, size)

/** Entry descriptors read live resources; their arrays, bindings and readers are allocated once. */
export const bufferEntry = (
  binding: number,
  buffer: () => GPUBuffer | undefined,
  offset?: () => number | undefined,
  size?: () => number | undefined,
): GPUBindGroupEntry => ({ binding, resource: liveBuffer(buffer, offset, size) })
export const resourceEntry = (
  binding: number,
  resource: () => GPUBindingResource | undefined,
): GPUBindGroupEntry => new LiveEntry(binding, resource)
/** Resolve each resource from its owner when read, including after the owner replaces it: the
 *  instance of a class made for `readers`, one getter on its prototype a reader. */
export function liveResources<T>(readers: { [K in keyof T]: () => T[K] | undefined }): T {
  class Live {}
  for (const key of Object.keys(readers) as (keyof T)[])
    Object.defineProperty(Live.prototype, key, { get: readers[key] })
  return new Live() as T
}
