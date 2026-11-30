/**
 * How the dense geometry's contents are made (`dense-geometry.ts`): a content from its own vertex
 * and triangle lists — written by hand where the page hands them (`ChartEngine.buffer`), laid into a
 * maker's spare strip otherwise —, parts merged into one content, a maker's shape pushed vertex by
 * vertex, a shape parted in two halves for two materials, and the makers each bay places with.
 */
import type { BufferAttribute } from '../../../packages/sdk-core/src/world/buffer/attribute.ts'
import type { ChartEngine, ChartNode, ChartWorld, Vec3 } from './chart.ts'

/** A shape the chart makes. */
export type DenseShape = ReturnType<ChartEngine['geometry']['box']>
/** A paint the chart makes. */
export type DensePaint = ReturnType<ChartEngine['material']['meshStandard']>
/** A node the chart places: a mesh or a group. */
export type DenseNode = Parameters<ChartWorld['scene']['add']>[0]

/** The numbers of `shape`'s list `name`, written in place by the makers here. */
const listOf = (shape: DenseShape, name: string) =>
  (shape.getAttribute(name) as BufferAttribute).array as Float32Array

/**
 * The content of `positions` (three numbers a vertex) and `index` (three vertices a triangle), its
 * `normals` where given, else each vertex's the faces round it give (`computeVertexNormals`): one
 * content whatever page makes it. Where the page hands no vertex lists, a plane's strip taken apart
 * holds them — its vertices written, its spare ones on the first, its triangles named by `index`.
 */
export function denseGeometryBuilt(
  { geometry, buffer }: ChartEngine,
  positions: Float32Array,
  index: Uint32Array,
  normals?: Float32Array,
): DenseShape {
  if (buffer) {
    const position = buffer.float32(positions, 3)
    const triangles = buffer.uint32(index, 1)
    if (normals)
      return geometry.createBuffer({
        position,
        normal: buffer.float32(normals, 3),
        index: triangles,
      })
    return geometry.createBuffer({ position, index: triangles }).computeVertexNormals()
  }
  const spare = geometry.plane(1, 1, Math.ceil(positions.length / 18), 1).toNonIndexed()
  spare.deleteAttribute('uv')
  const held = listOf(spare, 'position')
  held.set(positions)
  for (let k = positions.length; k < held.length; k += 3) held.set(positions.subarray(0, 3), k)
  spare.setAttribute('position', spare.getAttribute('position')!)
  spare.setIndex(index)
  spare.computeVertexNormals()
  if (normals) listOf(spare, 'normal').set(normals)
  return spare
}

/** A part of a merged content: a maker's shape, already placed, turned inside out where `flip`. */
export interface DensePart {
  readonly shape: DenseShape
  readonly flip?: boolean
}

/** One content of `parts`, each keeping its own normals: what one mesh of many pieces is — a tree's
 *  boughs, a bush's twigs, a box's walls —, simplified as one. */
export function denseGeometryMerge(engine: ChartEngine, parts: readonly DensePart[]) {
  const lists = parts.map(({ shape, flip }) => {
    const positions = listOf(shape, 'position')
    const order = shape.getIndex()?.array
    const index = order ?? Uint32Array.from({ length: positions.length / 3 }, (_, k) => k)
    return { positions, normals: listOf(shape, 'normal'), index, flip }
  })
  const vertices = lists.reduce((sum, { positions }) => sum + positions.length, 0)
  const corners = lists.reduce((sum, { index }) => sum + index.length, 0)
  const positions = new Float32Array(vertices),
    normals = new Float32Array(vertices),
    index = new Uint32Array(corners)
  let v = 0,
    c = 0
  for (const part of lists) {
    const base = v / 3
    positions.set(part.positions, v)
    for (let k = 0; k < part.normals.length; k++)
      normals[v + k] = part.flip ? -part.normals[k]! : part.normals[k]!
    // Turned inside out, each triangle is wound the other way.
    const [b, d] = part.flip ? [2, 1] : [1, 2]
    for (let k = 0; k < part.index.length; k += 3) {
      index[c + k] = base + part.index[k]!
      index[c + k + 1] = base + part.index[k + b]!
      index[c + k + 2] = base + part.index[k + d]!
    }
    v += part.positions.length
    c += part.index.length
  }
  return denseGeometryBuilt(engine, positions, index, normals)
}

/** `shape` with each vertex moved by `move`, handed the positions and the rank of the vertex's
 *  first number; its normals made again from the moved faces. */
export function denseGeometryMoved(
  shape: DenseShape,
  move: (positions: Float32Array, at: number) => void,
) {
  const positions = listOf(shape, 'position')
  for (let at = 0; at < positions.length; at += 3) move(positions, at)
  shape.setAttribute('position', shape.getAttribute('position')!)
  return shape.computeVertexNormals()
}

/** A plane of `width` by `height` metres cut `across` by `up` times, facing +z, pushed along z by
 *  `rise` of its own x and y: a relief, a wall's or, laid down, a ground's. */
export function denseGeometryRelief(
  { geometry }: ChartEngine,
  [width, height]: readonly [number, number],
  [across, up]: readonly [number, number],
  rise: (x: number, y: number) => number,
) {
  return denseGeometryMoved(geometry.plane(width, height, across, up), (p, at) => {
    p[at + 2] = p[at + 2]! + rise(p[at]!, p[at + 1]!)
  })
}

/** `shape`'s triangles parted by the side of x = 0 their middle lies on, as two groups: the first
 *  material on −x, the second on +x, the seam between them where the two halves meet. */
export function denseGeometryHalves(shape: DenseShape) {
  const positions = listOf(shape, 'position')
  const index = shape.getIndex()!.array
  const sides: number[][] = [[], []]
  for (let k = 0; k < index.length; k += 3) {
    const x =
      positions[index[k]! * 3]! + positions[index[k + 1]! * 3]! + positions[index[k + 2]! * 3]!
    sides[x < 0 ? 0 : 1]!.push(index[k]!, index[k + 1]!, index[k + 2]!)
  }
  shape.setIndex(Uint32Array.from([...sides[0]!, ...sides[1]!]))
  shape.clearGroups()
  shape.addGroup(0, sides[0]!.length, 0)
  shape.addGroup(sides[0]!.length, sides[1]!.length, 1)
  return shape
}

/** A placement of an instanced mesh: where, its turn in radians about x, y and z, its scale. */
export interface DensePlacement {
  readonly at: Vec3
  readonly turn: Vec3
  readonly size: number
}

/** The makers each bay places with over `engine`: a paint per colour, a mesh put under a parent at
 *  a place, a turn and a scale. */
export function denseGeometryKit(engine: ChartEngine) {
  const { material, object } = engine
  const paints = new Map<string, DensePaint>()
  /** The paint of `colour`, one per colour, roughness, metalness and side: both sides where
   *  `double`, a leaf's or a blade's, which the eye sees from under as from over. */
  const paint = (colour: string, roughness = 0.7, metalness = 0, double = false) => {
    const key = `${colour}/${roughness}/${metalness}/${double}`
    const side = double ? 'double' : 'front'
    let made = paints.get(key)
    if (!made)
      paints.set(key, (made = material.meshStandard({ color: colour, roughness, metalness, side })))
    return made
  }
  /** A mesh of `shape` in `look` under `parent`, at `at`, turned by `turn` (radians about x, y,
   *  z), scaled by `size`. */
  const put = (
    parent: DenseNode,
    shape: DenseShape,
    look: DensePaint | DensePaint[],
    at: Vec3,
    turn: Vec3 = [0, 0, 0],
    size = 1,
  ): ChartNode => {
    const node = object.mesh(shape, look)
    node.position.set(...at)
    node.rotation.set(...turn)
    node.scale.setScalar(size)
    parent.add(node)
    return node
  }
  const { math } = engine
  const matrix = math.matrix4(),
    turned = math.quaternion(),
    angles = math.euler(),
    where = math.vector3(),
    scale = math.vector3()
  /** One instanced mesh of `shape` in `look` under `parent`, of `capacity` placements, placement
   *  `k` where `placed(k)` says: few contents, many placements. */
  const many = (
    parent: DenseNode,
    shape: DenseShape,
    look: DensePaint,
    capacity: number,
    placed: (k: number) => DensePlacement,
  ) => {
    const node = engine.object.instanced(shape, look, capacity)
    const matrices = new Float32Array(capacity * 16)
    for (let k = 0; k < capacity; k++) {
      const { at, turn, size } = placed(k)
      turned.setFromEuler(angles.set(...turn))
      matrix.compose(where.set(...at), turned, scale.set(size, size, size))
      matrices.set(matrix.elements, k * 16)
    }
    node.setMatrices(matrices)
    parent.add(node)
    return node
  }
  return { engine, paint, put, many }
}

/** The makers of `denseGeometryKit`. */
export type DenseKit = ReturnType<typeof denseGeometryKit>

/** What `make` makes, once a key: the contents, made the first time a lay asks them. */
export function denseGeometryOnce<T>() {
  const made = new Map<string, T>()
  return (key: string, make: () => T) => {
    let held = made.get(key)
    if (held === undefined) made.set(key, (held = make()))
    return held
  }
}
