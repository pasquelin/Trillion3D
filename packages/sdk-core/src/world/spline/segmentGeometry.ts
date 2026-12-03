/**
 * THE GEOMETRY OF ONE SEGMENT: `copies` copies of the source one after the other — the bent lists
 * baked (`bake.ts`), every other list copied as it is, the triangles of each material run of every
 * copy together so a segment draws one run a material, as its source does.
 */
import { BufferAttribute } from '../buffer/attribute.ts'
import type { BufferTypedArray } from '../buffer/elements.ts'
import type { Geometry } from '../geometry/geometry.ts'
import type { BakedLists } from './bake.ts'
import type { SourceShape } from './sourceShape.ts'

/** The triangles of `copies` copies of `shape`, each run of its material runs across every copy,
 *  and those runs: none where the source has one material. */
function tiledTriangles(shape: SourceShape, copies: number) {
  const runs = shape.runs ?? [{ start: 0, count: shape.index.length, materialIndex: 0 }]
  const corners = runs.reduce((sum, run) => sum + run.count, 0) * copies
  const Kind = shape.count * copies > 0xffff ? Uint32Array : Uint16Array
  const index = new Kind(corners),
    groups = []
  let at = 0
  for (const run of runs) {
    groups.push({ start: at, count: run.count * copies, materialIndex: run.materialIndex })
    for (let copy = 0; copy < copies; copy++)
      for (let k = 0; k < run.count; k++)
        index[at++] = shape.index[run.start + k] + copy * shape.count
  }
  return { index, groups: shape.runs ? groups : [] }
}

/** `list` repeated `copies` times, in its own kind of numbers. */
function repeated(array: BufferTypedArray, copies: number) {
  const Kind = array.constructor as new (length: number) => BufferTypedArray
  const out = new Kind(array.length * copies)
  for (let copy = 0; copy < copies; copy++) out.set(array, copy * array.length)
  return out
}

/** Gives `geometry` the lists of `copies` copies of `shape`, its bent ones `lists` (baked or to be
 *  baked), every list, triangle and run it held before let go. */
export function shapeSegment(
  geometry: Geometry,
  shape: SourceShape,
  copies: number,
  lists: BakedLists,
) {
  for (const name of Object.keys(geometry.attributes)) geometry.deleteAttribute(name)
  geometry.setAttribute('position', new BufferAttribute(lists.positions, 3))
  if (lists.normals) geometry.setAttribute('normal', new BufferAttribute(lists.normals, 3))
  if (lists.tangents) geometry.setAttribute('tangent', new BufferAttribute(lists.tangents, 4))
  for (const { name, array, itemSize, normalized } of shape.copied)
    geometry.setAttribute(name, new BufferAttribute(repeated(array, copies), itemSize, normalized))
  const { index, groups } = tiledTriangles(shape, copies)
  geometry.setIndex(new BufferAttribute(index, 1))
  geometry.clearGroups()
  for (const { start, count, materialIndex } of groups)
    geometry.addGroup(start, count, materialIndex)
}

/** The bent lists `geometry` holds, to bake into in place. */
export function heldLists(geometry: Geometry): BakedLists {
  const { position, normal, tangent } = geometry.attributes as Record<string, BufferAttribute>
  return {
    positions: position.array as Float32Array,
    normals: (normal?.array as Float32Array | undefined) ?? null,
    tangents: (tangent?.array as Float32Array | undefined) ?? null,
  }
}

/** Tells every reader of `geometry` its bent lists were written in place. */
export function rewritten(geometry: Geometry) {
  for (const name of ['position', 'normal', 'tangent'])
    if (geometry.attributes[name]) geometry.attributes[name].needsUpdate = true
}
