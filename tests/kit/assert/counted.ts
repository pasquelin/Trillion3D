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
