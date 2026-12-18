/**
 * `make`, run once a device — the one it is given: a session's handle keeps its own, which goes
 * with the session; a stand-in every session binds alike is made once in the device's tenure
 * (`oncePerSharedDevice`, `deviceTenure.ts`) — and kept for every later caller: what prepare
 * compiles is what a later frame finds made. A promise that rejects or makes nothing is dropped, and made again at the next
 * call: one failed build is never kept as the device's answer. A call that finds its value made
 * allocates nothing.
 */
export function oncePerDevice<T>(make: (device: GPUDevice) => T) {
  const made = new WeakMap<GPUDevice, T>()
  const once = (device: GPUDevice) => {
    let value = made.get(device)
    if (value !== undefined) return value
    value = make(device)
    made.set(device, value)
    dropFailed(made, device, value)
    return value
  }
  return Object.assign(once, {
    /** What was made for `device`, asking nothing. */
    known: (device: GPUDevice) => made.get(device),
    /** Drops what was made for `device`: its next call makes it again. */
    forget: (device: GPUDevice) => void made.delete(device),
  })
}

/**
 * `value`, just made and held in `held` under `key`, dropped where it is a promise that rejects or
 * makes nothing — while `key` still holds it: a build forgotten while it ran, then refused after
 * another was made in its place, drops nothing of that other. Apart from the callers' lookup: a
 * function whose arguments a closure captures makes their context at each call, so the lookup that
 * finds its value made would allocate one.
 */
function dropFailed<K>(
  held: { get(key: K): unknown; delete(key: K): unknown },
  key: K,
  value: unknown,
) {
  if (!(value instanceof Promise)) return
  const drop = () => held.get(key) === value && held.delete(key)
  value.then((result) => result === undefined && drop(), drop)
}

/** What holds values by key — one device's, one view's —: a key that is an object is held weakly, so that a value made for a key nothing names any more goes with it (a set of programs a session replaced); the other keys (a format, a flag) are held for good. */
export function keyedValues<K, T>() {
  const named = new Map<K, T>(),
    objects = new WeakMap<WeakKey, T>()
  const isObject = (key: K): key is K & WeakKey =>
    (typeof key === 'object' && key !== null) || typeof key === 'function'
  return {
    get: (key: K) => (isObject(key) ? objects.get(key) : named.get(key)),
    set: (key: K, value: T) =>
      void (isObject(key) ? objects.set(key, value) : named.set(key, value)),
    delete: (key: K) => void (isObject(key) ? objects.delete(key) : named.delete(key)),
  }
}

/**
 * `make`, run once a device and a key and kept for every later caller of both: what a build that depends on a choice (a storage format) compiles
 * is found made at a later frame. A promise that rejects or makes nothing is dropped, and made again at the next call, as `oncePerDevice` does.
 * A key that is an object is held weakly: the value goes when nothing names the key.
 */
export function oncePerDeviceKey<K, T>(make: (device: GPUDevice, key: K) => T) {
  const made = new WeakMap<GPUDevice, ReturnType<typeof keyedValues<K, T>>>()
  return Object.assign(
    (device: GPUDevice, key: K) => {
      let ofDevice = made.get(device)
      if (!ofDevice) made.set(device, (ofDevice = keyedValues<K, T>()))
      let value = ofDevice.get(key)
      if (value !== undefined) return value
      value = make(device, key)
      ofDevice.set(key, value)
      dropFailed(ofDevice, key, value)
      return value
    },
    {
      /** What was made for a device and a key, asking nothing. */
      known: (device: GPUDevice, key: K) => made.get(device)?.get(key),
      /** Drops the value of a device and a key: a key that was a text is not kept for good. The
       *  next call makes it again. */
      forget: (device: GPUDevice, key: K) => void made.get(device)?.delete(key),
      /** Drops every value of a device, whatever its key: the next calls make them again. */
      forgetDevice: (device: GPUDevice) => void made.delete(device),
    },
  )
}
