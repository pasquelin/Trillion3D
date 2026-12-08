// A field a test changes, given back after it as the test found it.

/** The fields each test keeps, by the object holding them. */
const keptBy = new WeakMap<object, WeakMap<object, Set<string>>>()

/** `holder`'s field `key` given back after the test `t` as `t` first found it, absent where it was
 *  absent: kept once a test, so a test that changes the field twice gets back the value it found,
 *  never the one its first change left (`t.after` runs its hooks in the order they were added). */
export function restoredAfter(
  t: { after(done: () => void): void },
  holder: Record<string, unknown>,
  key: string,
) {
  let ofTest = keptBy.get(t)
  if (!ofTest) keptBy.set(t, (ofTest = new WeakMap()))
  let keys = ofTest.get(holder)
  if (!keys) ofTest.set(holder, (keys = new Set()))
  if (keys.has(key)) return
  keys.add(key)
  const had = key in holder,
    kept = holder[key]
  t.after(() => {
    if (had) holder[key] = kept
    else delete holder[key]
  })
}
