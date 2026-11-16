/**
 * THE RECORDS A FRAME WRITES IN PLACE at the top of a module, so a frame makes no garbage
 * (`docs/engine/rules-across-files.md`): a pass's descriptor and its attachments, an encode's
 * inputs, a list refilled with a count. Made once when its module loads, each is rewritten by the
 * frame that reads it, so between two frames it still names what the last one drew with — a
 * session's device, its targets, its lights —, and a closed session would live on through it, its
 * world with it, until another session draws the same step.
 *
 * Every such record is made by `frameRecord`, which keeps what it and the parts it holds — a plain
 * object or a list its module made — held when the module loaded; a session's close
 * (`disposeWebgpuPages`) puts every one back as it was then (`restFrameRecords`): a field written
 * since that names an object reads undefined again — a number, a flag or a text names nothing and
 * is left, where an `undefined` would box every fraction a frame writes there after (`names`) —, a
 * field it had takes its first value back, a list its first length and slots, a map or a set is
 * empty. A frame writes what it reads of a record before it reads it, the page's first frame
 * included, so a record at rest changes no image.
 */

/** `T` whose fields are written in place: a record a frame writes (`frameRecord`), an input held
 *  and written again at each image, an `into` a reader fills. The one declaration of the type. */
export type Written<T> = { -readonly [K in keyof T]: T[K] }

/** How each record and part goes back to its first state, in the order they were kept. */
const rests: (() => void)[] = []
/** The records and parts kept, each once however many records hold it. */
const kept = new WeakSet<object>()

/** `record`, a record a frame writes in place, put back as it and its parts are now at every
 *  session's close. */
export function frameRecord<T extends object>(record: T): T {
  keep(record)
  return record
}

/** Every record a frame writes in place put back as its module made it (`frameRecord`): what they
 *  named of a closed session is let go. */
export function restFrameRecords() {
  for (const rest of rests) rest()
}

/** Whether `value` can name what a session made: an object or a function. */
const names = (value: unknown) =>
  (typeof value === 'object' && value !== null) || typeof value === 'function'

/** A part of a record its module made: a plain object or a list, which a frame may write too. */
const isPart = (value: unknown): value is object =>
  typeof value === 'object' &&
  value !== null &&
  !Object.isFrozen(value) &&
  (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype)

function keep(part: object) {
  if (kept.has(part)) return
  kept.add(part)
  if (part instanceof Map || part instanceof Set) {
    rests.push(() => part.clear())
    return
  }
  const values: unknown[] = Array.isArray(part) ? part : Object.values(part)
  rests.push(restOf(part))
  for (const value of values) if (isPart(value)) keep(value)
}

function restOf(part: object): () => void {
  if (Array.isArray(part)) {
    const first = part.slice()
    return () => {
      part.length = first.length
      for (let i = 0; i < first.length; i++) part[i] = first[i]
    }
  }
  const fields = part as Record<string, unknown>,
    first = { ...fields }
  return () => {
    for (const key in fields) if (!(key in first) && names(fields[key])) fields[key] = undefined
    Object.assign(fields, first)
  }
}
