/** `value` copied whole — a typed array as a list — and frozen, every object and list in it too:
 *  what a ragdoll hands a page of its own (`Ragdoll.asset`, `Ragdoll.tuning`), which the page
 *  cannot change under it. */
export function frozenCopy<T>(value: T): T {
  if (!value || typeof value !== 'object') return value
  if (ArrayBuffer.isView(value)) return Object.freeze(Array.from(value as never)) as T
  if (Array.isArray(value)) return Object.freeze(value.map(frozenCopy)) as T
  const copy: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(value)) copy[key] = frozenCopy(field)
  return Object.freeze(copy) as T
}
