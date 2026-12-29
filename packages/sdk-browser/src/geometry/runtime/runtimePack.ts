import type { DrawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { sum } from '../../../../math/src/scalar/quantile.ts'
import { drawnKind } from '../../../../sdk-core/src/world/geometry/drawnKind.ts'
import { alignUp } from '../../../../math/src/scalar/integers.ts'

/** The words before the arrays: five lengths, whether they are faces, whether a blended material
 *  wears them, a deformation's influences and targets, whether the cut builds coarser levels, then
 *  the joints of the skeleton a skin is drawn through plus one, 0 where none is known. */
const HEADER_WORDS = 11
const drawnFaces = (d: DrawnTriangles) => drawnKind(d) === 'faces'

/** Drawn triangles as one buffer: its header (`HEADER_WORDS`), then the five arrays, every one
 *  four-byte wide. `blended` is part of the content: its pages sit on a finer grid. Faces have
 *  area: they alone take the spatial clusters and a proxy (`cutDrawnTriangles`). `levels` too: a
 *  static surface is cut with its coarser levels, a dynamic one, whose vertices are rewritten in
 *  place, without. */
export function packDrawn(drawn: DrawnTriangles, blended: boolean, levels: boolean): ArrayBuffer {
  const parts = [drawn.positions, drawn.normals, drawn.uvs, drawn.colors, drawn.indices]
  const deformation = drawn.deformation
  if (deformation?.joints && deformation.weights)
    parts.push(deformation.joints, deformation.weights)
  for (const target of deformation?.targets ?? []) parts.push(target.positions, target.normals)
  const lengths = parts.map((part) => part?.length ?? 0)
  const packed = new Uint32Array(HEADER_WORDS + sum(lengths))
  packed.set([...lengths.slice(0, 5), Number(drawnFaces(drawn)), Number(blended)])
  packed[7] = deformation?.joints && deformation.weights ? (deformation.influences ?? 4) : 0
  packed[8] = deformation?.targets.length ?? 0
  packed[9] = Number(levels)
  packed[10] = packed[7] && deformation?.skinJoints !== undefined ? deformation.skinJoints + 1 : 0
  let at = HEADER_WORDS
  for (const part of parts)
    if (part) {
      packed.set(new Uint32Array(part.buffer, part.byteOffset, part.length), at)
      at += part.length
    }
  return packed.buffer
}

/** The triangles of what `packDrawn` wrote, of any surface. */
export const packedTriangles = (buffer: ArrayBuffer) =>
  new Uint32Array(buffer, 0, HEADER_WORDS)[4] / 3

/** The triangles of what `packDrawn` wrote, where several workers may share its cut
 *  (`geometry/work/sharedCut.ts`): a static surface's — faces, neither blended nor deformed —, its
 *  levels asked or not; 0 for any other. */
export function shareableTriangles(buffer: ArrayBuffer) {
  const header = new Uint32Array(buffer, 0, HEADER_WORDS)
  // Faces, blended, influences, targets: the words `packDrawn` writes at 5 to 8.
  return header[5] && !header[6] && !header[7] && !header[8] ? header[4] / 3 : 0
}

/** The triangles of what `packDrawn` wrote, where its cut takes the levels of a static surface
 *  (`shareableTriangles`, its levels asked); 0 for any other. */
export const sharedTriangles = (buffer: ArrayBuffer) =>
  new Uint32Array(buffer, 0, HEADER_WORDS)[9] ? shareableTriangles(buffer) : 0

/** The triangles `packDrawn` wrote, as views on its buffer, whether they are faces, whether a
 *  blended material wears them and whether their cut builds coarser levels. */
export function unpackDrawn(buffer: ArrayBuffer): {
  drawn: DrawnTriangles
  faces: boolean
  blended: boolean
  levels: boolean
} {
  const header = new Uint32Array(buffer, 0, HEADER_WORDS),
    faces = header[5] === 1,
    blended = header[6] === 1,
    levels = header[9] === 1
  let at = header.byteLength
  const take = <T>(make: (b: ArrayBuffer, offset: number, length: number) => T, i: number) => {
    const view = header[i] ? make(buffer, at, header[i]) : null
    at += header[i] * 4
    return view
  }
  const float = (b: ArrayBuffer, offset: number, length: number) =>
    new Float32Array(b, offset, length)
  const words = (b: ArrayBuffer, offset: number, length: number) =>
    new Uint32Array(b, offset, length)
  const drawn: DrawnTriangles = {
    positions: take(float, 0)!,
    // Triangles without normals carry none: their pages have none either.
    normals: take(float, 1) ?? new Float32Array(0),
    uvs: take(float, 2),
    colors: take(float, 3),
    indices: take(words, 4)!,
  }
  const vertices = drawn.positions.length / 3
  const list = (length: number) => {
    const view = new Float32Array(buffer, at, length)
    at += length * 4
    return view
  }
  if (header[7] || header[8])
    drawn.deformation = {
      ...(header[7]
        ? {
            joints: list(vertices * header[7]),
            weights: list(vertices * header[7]),
            influences: header[7],
            ...(header[10] ? { skinJoints: header[10] - 1 } : {}),
          }
        : {}),
      targets: Array.from({ length: header[8] }, () => ({
        positions: list(vertices * 3),
        normals: list(vertices * 3),
      })),
    }
  return { drawn, faces, blended, levels }
}

/** The words before an assembly's arrays: the bytes of its packed roots, then the doubles of its
 *  parts and of its placements, and a fourth that starts the roots on eight bytes. */
const ASSEMBLY_WORDS = 4

/**
 * The roots of an assembly's parts and its placements as one buffer (`assembleRoots`, op
 * `assemble`): its header (`ASSEMBLY_WORDS`), the roots packed as drawn triangles (`packDrawn`),
 * then, from a multiple of eight, the parts' and the placements' doubles.
 */
export function packAssembly(roots: DrawnTriangles, parts: Float64Array, instances: Float64Array) {
  const drawn = packDrawn(roots, false, false)
  const at = alignUp(ASSEMBLY_WORDS * 4 + drawn.byteLength, 8)
  const packed = new ArrayBuffer(at + (parts.length + instances.length) * 8)
  new Uint32Array(packed, 0, ASSEMBLY_WORDS).set([drawn.byteLength, parts.length, instances.length])
  new Uint8Array(packed, ASSEMBLY_WORDS * 4).set(new Uint8Array(drawn))
  new Float64Array(packed, at).set(parts)
  new Float64Array(packed, at + parts.length * 8).set(instances)
  return packed
}

/** The roots, parts and placements `packAssembly` wrote, the roots copied out, the rest as views. */
export function unpackAssembly(buffer: ArrayBuffer) {
  const [bytes, parts, instances] = new Uint32Array(buffer, 0, ASSEMBLY_WORDS)
  const roots = unpackDrawn(buffer.slice(ASSEMBLY_WORDS * 4, ASSEMBLY_WORDS * 4 + bytes)).drawn
  const at = alignUp(ASSEMBLY_WORDS * 4 + bytes, 8)
  return {
    roots,
    parts: new Float64Array(buffer, at, parts),
    instances: new Float64Array(buffer, at + parts * 8, instances),
  }
}
