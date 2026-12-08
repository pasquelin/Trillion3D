// Generated glTF shapes the proofs compile: the writer of one mesh and its compile, and a dense
// sphere cooked with simplification — its clusters have levels of detail, so the stretch of a
// placement decides how much of it is drawn. Nothing here names a site example.
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compileFullCache } from '../../../scripts/native/native-compiler.ts'
import { measureOutput } from '../../../bench/core/paths.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { bufferPacker } from '../../../scripts/dev/fixtures/gltf.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { PI, TAU } from '../../../packages/math/src/constants.ts'
import type { HlodOptions } from '../../../packages/sdk-core/src/contracts/hlodOptions.ts'
import { appendAll, maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'

/** The glTF of one mesh, `positions` and `normals` of `count` vertices and its `indices`, painted
 *  `color`, under `nodes` (the mesh node first), its binary beside it as `shape.bin`; `skin`, extra
 *  attributes and the skin of node 0, when the case has them. */
export function shapeSource(
  directory: string,
  shape: { positions: number[]; normals: number[]; indices: number[]; indexType?: 5123 | 5125 },
  color: number[],
  extra: {
    attributes?: Record<string, number>
    accessors?: object[]
    bytes?: Buffer[]
    views?: { byteLength: number }[]
    nodes?: object[]
    skins?: object[]
    scene?: number[]
    /** The material's glTF fields beside its colour. */
    surface?: Record<string, unknown>
  } = {},
) {
  const indexType = shape.indexType ?? 5123
  const index = indexType === 5123 ? new Uint16Array(shape.indices) : new Uint32Array(shape.indices)
  const parts = [
    Buffer.from(new Float32Array(shape.positions).buffer),
    Buffer.from(new Float32Array(shape.normals).buffer),
    Buffer.from(index.buffer),
    ...(extra.bytes ?? []),
  ]
  const views = parts.map((part) => ({ byteLength: part.length }))
  let offset = 0
  const bufferViews = views.map(({ byteLength }) => {
    const view = { buffer: 0, byteOffset: offset, byteLength }
    offset += ceilDiv(byteLength, 4) * 4
    return view
  })
  const padded = Buffer.concat(
    parts.map((part) => Buffer.concat([part, Buffer.alloc((4 - (part.length % 4)) % 4)])),
  )
  const lows = [0, 1, 2].map((axis) => minOf(shape.positions.filter((_, i) => i % 3 === axis)))
  const highs = [0, 1, 2].map((axis) => maxOf(shape.positions.filter((_, i) => i % 3 === axis)))
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: extra.scene ?? [0] }],
    nodes: extra.nodes ?? [{ mesh: 0 }],
    ...(extra.skins && { skins: extra.skins }),
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, ...extra.attributes },
            indices: 2,
            material: 0,
          },
        ],
      },
    ],
    materials: [
      {
        pbrMetallicRoughness: { baseColorFactor: color, metallicFactor: 0, roughnessFactor: 0.8 },
        ...extra.surface,
      },
    ],
    buffers: [{ uri: 'shape.bin', byteLength: padded.length }],
    bufferViews,
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        type: 'VEC3',
        count: shape.positions.length / 3,
        min: lows,
        max: highs,
      },
      { bufferView: 1, componentType: 5126, type: 'VEC3', count: shape.normals.length / 3 },
      { bufferView: 2, componentType: indexType, type: 'SCALAR', count: shape.indices.length },
      ...(extra.accessors ?? []),
    ],
  }
  mkdirSync(directory, { recursive: true })
  writeFileSync(resolve(directory, 'shape.bin'), padded)
  writeFileSync(resolve(directory, 'shape.gltf'), JSON.stringify(gltf))
}

/** A UV sphere of `rings` × `segments` quads, radius 1. */
function sphere(rings: number, segments: number) {
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = []
  for (let r = 0; r <= rings; r++)
    for (let s = 0; s <= segments; s++) {
      const v = (r / rings) * PI,
        u = (s / segments) * TAU
      const n = [Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u)]
      appendAll(positions, n)
      appendAll(normals, n)
    }
  for (let r = 0; r < rings; r++)
    for (let s = 0; s < segments; s++) {
      const a = r * (segments + 1) + s,
        b = a + segments + 1
      indices.push(a, b, a + 1, a + 1, b, b + 1)
    }
  return { positions, normals, indices, indexType: 5125 as const }
}

/** The compiled manifest of a dense UV sphere cooked with simplification: its clusters have levels
 *  of detail, so the stretch of a placement decides how much of it is drawn. */
export const sphereModel = (name: string, color: number[]) =>
  generatedModel(
    `append-models-${name}`,
    (source) => shapeSource(source, sphere(160, 240), color),
    {
      simplification: 'qem-endpoints',
    },
  )

/** How a model is compiled: its simplification, the HLOD it names, its meshes' build. */
type CompileOptions = {
  simplification?: 'none' | 'qem-endpoints'
  hlod?: HlodOptions
  meshBuild?: { distanceField: boolean }
}

/** Compiles `source` into `<out>/cache` as `options` say, and gives the address of its manifest. */
export function compileModel(out: string, source: string, options: CompileOptions = {}) {
  compileFullCache({
    cwd: REPOSITORY_ROOT,
    source,
    cache: resolve(out, 'cache'),
    resourceBase: `${pathToFileURL(source).href}/`,
    ...options,
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  return pathToFileURL(resolve(out, 'cache/native/full/manifest.json')).href
}

/** The manifest of the scene `write` writes into the source of the proofs' area `name`, compiled
 *  there as `options` say (`compileModel`). Compiled again at each call: the area is the proof's own. */
export function generatedModel(
  name: string,
  write: (source: string) => void,
  options: CompileOptions = {},
) {
  const out = measureOutput('gpu-proofs', name)
  const source = resolve(out, 'source')
  write(source)
  return compileModel(out, source, options)
}

export type Vec = [number, number, number]
/** A mesh: its corners, their normals and its triangles' corner ranks. */
export interface Shape {
  positions: number[]
  normals: number[]
  indices: number[]
}

/** The quad of corners `c`, counter-clockwise seen from the side its normal `n` points to, added to `shape`. */
export function quad(c: Vec[], n: Vec, shape: Shape = { positions: [], normals: [], indices: [] }) {
  const base = shape.positions.length / 3
  for (const corner of c) {
    appendAll(shape.positions, corner)
    appendAll(shape.normals, n)
  }
  shape.indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  return shape
}

/** The glTF buffer views and accessors of `shapes`, and one mesh of one primitive for each, wearing the material of its rank. */
export function packShapes(shapes: Shape[]) {
  const { views, accessors, chunks, accessor, byteLength } = bufferPacker(0)
  const meshes = shapes.map((shape, material) => ({
    primitives: [
      {
        attributes: { POSITION: accessor(shape.positions, 3), NORMAL: accessor(shape.normals, 3) },
        indices: accessor(shape.indices, 1),
        material,
      },
    ],
  }))
  return { views, accessors, chunks, byteLength, meshes }
}

/** The box from `low` to `high`, six quads with their normals out: on each axis `a`, the face looks along `a`, its corners go round in the
 *  order of the axes `a + 1` then `a + 2`, whose cross product is `a`, and are reversed for the low face. */
export function box(low: Vec, high: Vec) {
  const shape: Shape = { positions: [], normals: [], indices: [] }
  for (let a = 0; a < 3; a++)
    for (const side of [1, -1]) {
      const [u, v] = [(a + 1) % 3, (a + 2) % 3]
      const at = side > 0 ? high[a] : low[a]
      const corners = [
        [low[u], low[v]],
        [high[u], low[v]],
        [high[u], high[v]],
        [low[u], high[v]],
      ].map(([cu, cv]) => {
        const point: Vec = [0, 0, 0]
        point[a] = at
        point[u] = cu
        point[v] = cv
        return point
      })
      const normal: Vec = [0, 0, 0]
      normal[a] = side
      quad(side > 0 ? corners : corners.reverse(), normal, shape)
    }
  return shape
}

/** The ground: a square `half` metres from the origin each way in the plane `y = 0`, facing up. */
export const ground = (half: number) =>
  quad(
    [
      [-half, 0, -half],
      [-half, 0, half],
      [half, 0, half],
      [half, 0, -half],
    ],
    [0, 1, 0],
  )

/** The glTF of `shapes`, one mesh each wearing the material of its rank of `materials`, placed by
 *  `nodes` all in the scene, and its binary beside it, written in `directory`. */
export function sceneSource(
  directory: string,
  shapes: Shape[],
  nodes: object[],
  materials: object[],
) {
  const { views, accessors, chunks, byteLength, meshes } = packShapes(shapes)
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    buffers: [{ uri: 'scene.bin', byteLength: byteLength() }],
    bufferViews: views,
    accessors,
  }
  mkdirSync(directory, { recursive: true })
  writeFileSync(resolve(directory, 'scene.bin'), Buffer.concat(chunks))
  writeFileSync(resolve(directory, 'scene.gltf'), JSON.stringify(gltf))
}

/** A rough dielectric material of colour `rgb`, with the glTF fields `extra` adds. */
export const colour = (rgb: number[], extra = {}) => ({
  pbrMetallicRoughness: { baseColorFactor: [...rgb, 1], metallicFactor: 0, roughnessFactor: 0.8 },
  ...extra,
})
