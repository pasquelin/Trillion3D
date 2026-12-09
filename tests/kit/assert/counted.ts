/** `numbers` behind a view that counts each element read (`reads`): what proves a write reads the
 *  numbers it is given once, or none of them. */
export function counted<T extends object>(numbers: T) {
  const reads = { count: 0 }
  const view = new Proxy(numbers, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads.count++
      return Reflect.get(target, key, receiver)
    },
  })
  return { view, reads }
}

/** The reads of `key` on each of `objects` counted from now on (`count`), through a getter put on
 *  each: what proves a step reads a field once, or never. A write keeps its value, read as ever;
 *  `readOnly`, there is no setter and a write throws, as a field no step may write. */
export function countedProperty<T extends object>(
  objects: Iterable<T>,
  key: keyof T & string,
  { readOnly = false } = {},
) {
  const reads = { count: 0 }
  for (const object of objects) {
    let value = object[key]
    const { enumerable = true } = Object.getOwnPropertyDescriptor(object, key) ?? {}
    Object.defineProperty(object, key, {
      get: () => (reads.count++, value),
      set: readOnly ? undefined : (next: T[typeof key]) => void (value = next),
      configurable: true,
      enumerable,
    })
  }
  return reads
}
