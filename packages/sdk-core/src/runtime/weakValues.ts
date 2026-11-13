/**
 * VALUES HELD WEAKLY BY A KEY: what a record names by an id and something else holds — a light's
 * profile, a light's function material, a set of programs interned by its keys. A value lives as
 * long as what holds it, never for its key: one nothing holds is collected and its entry goes with
 * it, unless the key names another value by then. A value set again under a key, or deleted, is no
 * longer watched for it.
 */
export function weakValues<K, V extends object>() {
  const values = new Map<K, WeakRef<V>>()
  const gone = new FinalizationRegistry<K>((key) => {
    if (!values.get(key)?.deref()) values.delete(key)
  })
  /** The entry of `key` taken out, its value no longer watched for it: each entry's own reference
   *  is its token, so a value another key names is still watched for that one. */
  const drop = (key: K) => {
    const before = values.get(key)
    if (before) gone.unregister(before)
    return values.delete(key)
  }
  return {
    /** `value` named by `key`, whatever it named before. */
    set(key: K, value: V) {
      drop(key)
      const held = new WeakRef(value)
      values.set(key, held)
      gone.register(value, key, held)
    },
    /** The value `key` names, while anything holds it. */
    get: (key: K) => values.get(key)?.deref(),
    delete: drop,
  }
}
