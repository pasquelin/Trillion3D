// A device that reports a smaller binding than it holds: what a proof splits the engine's tables on,
// the device underneath the same (`../../gpu/dag/frameRangesPage.ts`, `../../gpu/reflections/proxyTablesPage.ts`).

/** `target` seen through `own`: each key `own` holds answers its value, every other member is
 *  `target`'s, a method called on `target`. */
export function overridden<T extends object>(target: T, own: Partial<Record<keyof T, unknown>>) {
  return new Proxy(target, {
    get: (of, key) => {
      if (Object.hasOwn(own, key)) return own[key as keyof T]
      const value = Reflect.get(of, key, of)
      return typeof value === 'function' ? value.bind(of) : value
    },
  })
}

/** `device` reporting `binding` bytes per buffer and per storage binding, every other limit and
 *  every call its own. */
export function reporting(device: GPUDevice, binding: number) {
  const capped = new Set<PropertyKey>(['maxBufferSize', 'maxStorageBufferBindingSize'])
  const limits = new Proxy(device.limits, {
    get: (target, key) => (capped.has(key) ? binding : Reflect.get(target, key, target)),
  })
  return overridden(device, { limits })
}
