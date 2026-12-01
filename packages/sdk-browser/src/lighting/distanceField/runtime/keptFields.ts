import { fieldKeyOf } from './fieldCache.ts'
import { landKept, type Build, type Fields } from './fieldLine.ts'

/**
 * A RUN-TIME FIELD'S BUILD AND THE PAGE'S FIELDS (`fieldCache.ts`): a build asked gets the field the page kept for its triangles; else
 * it waits for the session's build of them under way, its twin — same line, same pace: never held by another session —; else it is
 * that build, in line for the device (`runtimeFields.ts`), among the page's builds of them: the first of those to end with a field gives
 * it to the others, each session building on in its own line meanwhile — a session never waits for another's, which goes at that
 * session's pace, held by a world no longer drawn.
 */

/** `build` in line for the device, which goes through the line if it is not already. */
function inLine(fields: Fields, build: Build) {
  fields.line.push(build)
  fields.wake?.()
  fields.resume()
}

/** `build`, just asked: ended with the field the page kept for its triangles a turn later, as a build's end comes; else a twin of the
 *  session's build of them (`Build.twins`); else that build, joined to the page's (`FieldCache.join`), any of which ending first with a
 *  field ends it (`landKept`), and in line for the device. */
export function keptOrInLine(fields: Fields, build: Build) {
  const key = fieldKeyOf(build.tree, build.doubleSided)
  if (!key) return inLine(fields, build)
  const kept = fields.cache.take(key)
  if (kept) return queueMicrotask(() => landKept(fields, build, kept))
  const first = fields.byKey.get(key)
  if (first) return void (first.twins ??= []).push(build)
  fields.byKey.set(key, build)
  build.key = key
  const builder = (build.builder = fields.cache.join(key, fields.abort.signal))
  void builder.landed?.then((field) => field && landKept(fields, build, field))
  inLine(fields, build)
}
