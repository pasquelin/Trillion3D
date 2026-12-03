/**
 * The children of `box` as `keys` list them, in that order: each an element made once by `make`
 * and kept by its key (`elements`), moved only when out of place; the elements of keys no longer
 * listed removed and forgotten. A tick rewrites them in place, so a hint under the pointer stays.
 */
export function keyedChildren<E extends HTMLElement>(
  box: HTMLElement,
  elements: Map<string, E>,
  keys: readonly string[],
  make: (key: string) => E,
): E[] {
  const shown = keys.map((key, index) => {
    let element = elements.get(key)
    if (!element) elements.set(key, (element = make(key)))
    if (box.children[index] !== element) box.insertBefore(element, box.children[index] ?? null)
    return element
  })
  while (box.children.length > shown.length) box.lastElementChild!.remove()
  const kept = new Set(keys)
  for (const key of elements.keys()) if (!kept.has(key)) elements.delete(key)
  return shown
}
