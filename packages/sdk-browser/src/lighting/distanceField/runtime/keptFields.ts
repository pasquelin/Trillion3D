import { RAY_TRACING_TRIANGLE_BYTES } from '../../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import type { MeshField } from '../../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { fieldKeyOf } from './fieldCache.ts'
import { close, numberOf, type Build, type Fields } from './fieldLine.ts'

/**
 * A RUN-TIME FIELD'S BUILD AND THE PAGE'S FIELDS (`fieldCache.ts`): a build asked gets the field the page kept for its triangles, else
 * goes in line for the device (`runtimeFields.ts`), the page's build of them where none is under way, racing the one that is.
 */

/** The words of a triangle of a tree (`RayTracingTree.triangles`). */
const TRIANGLE_WORDS = RAY_TRACING_TRIANGLE_BYTES / 4

/** `build` ended with `kept`, the field the page kept or built for its triangles, numbered for these fields, where it did not end
 *  before: as a built one ends — told, its record saying none of its parts ran (`FieldBuildRecord.cached`). */
function landKept(fields: Fields, build: Build, kept: MeshField) {
  if (build.closed) return
  build.clock.record.cached = true
  build.clock.record.triangles = build.tree.triangles.length / TRIANGLE_WORDS
  close(fields, build, { ...kept, mesh: numberOf(fields, build) })
}

/** `build` in line for the device, which goes through the line if it is not already: the page's build of `key`, where it has none under
 *  way (`FieldCache.building`). */
function inLine(fields: Fields, build: Build, key: string | undefined) {
  build.lands = key ? fields.cache.building(key, fields.abort.signal) : undefined
  fields.line.push(build)
  fields.wake?.()
  fields.resume()
}

/** `build` in line, racing the page's build of the same triangles under way (`underWay`), whichever ends first giving its field
 *  (`landKept`, `close`): never waiting for that one alone, which goes at its own session's pace — that of a world no longer drawn, a
 *  game's editor, holds it. Where it ends with none, `build` becomes the page's build of `key`. */
function raced(
  fields: Fields,
  build: Build,
  underWay: Promise<MeshField | undefined>,
  key: string,
) {
  inLine(fields, build, undefined)
  void underWay.then((field) => {
    if (field) landKept(fields, build, field)
    else if (!build.closed) build.lands = fields.cache.building(key, fields.abort.signal)
  })
}

/** `build`, just asked: ended with the field the page kept for its triangles a turn later, as a build's end comes, else in line for the
 *  device (`inLine`), racing the page's build of them under way (`raced`). */
export function keptOrInLine(fields: Fields, build: Build) {
  const key = fieldKeyOf(build.tree, build.doubleSided)
  const found = key ? fields.cache.take(key) : undefined
  if (!key || !found) inLine(fields, build, key)
  else if (found instanceof Promise) raced(fields, build, found, key)
  else queueMicrotask(() => landKept(fields, build, found))
}
