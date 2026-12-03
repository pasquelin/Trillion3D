import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { HEIGHT_FIELD_HOLE } from '../../../../sdk-core/src/physics/engine.ts'
import type { PhysicsHeightField } from '../../../../sdk-core/src/physics/body/engine.ts'
import { componentRank, spanWithin } from './grid.ts'
import { markInternal } from '../../../../sdk-core/src/world/object/internalNode.ts'
import { dominantLayer } from './layers.ts'
import type { TerrainSamples } from './samples.ts'

/**
 * A TERRAIN'S COLLISION: each held component a hidden static mesh at its corner whose body is a
 * height field of its samples (`PhysicsHeightField`, Jolt's `HeightFieldShape`), each quad of the
 * material its dominant layer names (`dominantLayer`) — else its component's, else the terrain's —,
 * a hole of none. A write sends the region it moved alone (`writeHeightField`); the samples'
 * horizontal offsets stay out of it.
 */

/** The physics materials of component `rank`'s quads: its own first (the component's, else the
 *  terrain's), then each layer's, its own where the layer names none — with what a tyre leaves on
 *  each, which the tyre marks read at a wheel's terrain rank (`readGroundMatter`). */
function colliderMaterials(data: TerrainSamples, rank: number) {
  const own = data.componentMaterials[rank] ?? data.physicalMaterial
  const matter = (m: typeof own) => ({
    friction: m?.friction,
    restitution: m?.restitution,
    rubber: m?.rubber,
    print: m?.print,
  })
  return [matter(own), ...data.layers.map((layer) => matter(layer.physicalMaterial ?? own))]
}

/** The rank of terrain quad `(i, j)` in its collider's materials: a hole's, else one past its
 *  dominant layer, 0 where none dominates. */
const quadRank = (data: TerrainSamples, i: number, j: number) =>
  data.holes[j * (data.grid.samplesX - 1) + i] ? HEIGHT_FIELD_HOLE : 1 + dominantLayer(data, i, j)

/** The height field `collider` is made of. */
const fieldOf = (collider: Mesh) => collider.physics!.shape as PhysicsHeightField

/** The collision of component `(x, z)`, unwritten: hidden, wearing `material` (whose matter its
 *  quads of no physical material take), its heights and quad ranks zero until each row is read
 *  (`colliderRow`); it joins the scene once whole (`builds.ts`). */
export function unwrittenCollider(data: TerrainSamples, x: number, z: number, material: Material) {
  const { grain, quad } = data.grid,
    side = grain + 1
  const collider = markInternal(new Mesh(undefined, material))
  collider.name = `terrain collision ${x},${z}`
  collider.visible = false
  collider.castShadow = false
  collider.position.set(x * grain * quad, 0, z * grain * quad)
  const shape: PhysicsHeightField = {
    type: 'heightField',
    sampleCount: side,
    quad,
    heights: new Float32Array(side * side),
    materials: colliderMaterials(data, componentRank(data.grid, x, z)),
    quadMaterials: new Uint8Array(grain * grain),
  }
  collider.physics = { type: 'static', shape }
  return collider
}

/** Row `j` of component `(x, z)`'s `collider` read from `data`: its samples' heights and, but past
 *  its last, its quads' ranks. O(grain). */
export function colliderRow(data: TerrainSamples, collider: Mesh, x: number, z: number, j: number) {
  const { grain, samplesX } = data.grid,
    field = fieldOf(collider),
    side = grain + 1,
    from = (z * grain + j) * samplesX + x * grain
  ;(field.heights as Float32Array).set(data.heights.subarray(from, from + side), j * side)
  if (j === grain) return
  const ranks = field.quadMaterials as Uint8Array
  for (let i = 0; i < grain; i++)
    ranks[j * grain + i] = quadRank(data, x * grain + i, z * grain + j)
}

const own = new Float64Array(4)

/** The part of terrain span `[x0, z0, x1, z1]` within component `(x, z)`'s samples — its quads
 *  for `quads` — (`spanWithin`), in its own coordinates, as a region; none when they do not meet. */
function within(
  data: TerrainSamples,
  span: ArrayLike<number>,
  x: number,
  z: number,
  quads: boolean,
) {
  if (!spanWithin(data.grid, x, z, span, own, quads)) return null
  const { grain } = data.grid
  return {
    x: own[0] - x * grain,
    z: own[1] - z * grain,
    width: own[2] - own[0] + 1,
    depth: own[3] - own[1] + 1,
  }
}

/** Samples `[x0, z0, x1, z1]` of the terrain written: those of component `(x, z)`'s `collider`
 *  copied into its field and sent. */
export function colliderHeightsMoved(
  data: TerrainSamples,
  collider: Mesh,
  x: number,
  z: number,
  span: ArrayLike<number>,
) {
  const { grain, samplesX } = data.grid,
    field = fieldOf(collider),
    heights = field.heights as Float32Array
  const region = within(data, span, x, z, false)
  if (!region) return
  for (let j = region.z; j < region.z + region.depth; j++)
    for (let i = region.x; i < region.x + region.width; i++)
      heights[j * (grain + 1) + i] = data.heights[(z * grain + j) * samplesX + x * grain + i]
  collider.physics!.writeHeightField('heights', region)
}

/** Quads `[x0, z0, x1, z1]` of the terrain holed or painted: the ranks of component `(x, z)`'s
 *  `collider` read again there and sent. */
export function colliderQuadsMoved(
  data: TerrainSamples,
  collider: Mesh,
  x: number,
  z: number,
  span: ArrayLike<number>,
) {
  const { grain } = data.grid,
    ranks = fieldOf(collider).quadMaterials as Uint8Array
  const region = within(data, span, x, z, true)
  if (!region) return
  for (let j = region.z; j < region.z + region.depth; j++)
    for (let i = region.x; i < region.x + region.width; i++)
      ranks[j * grain + i] = quadRank(data, x * grain + i, z * grain + j)
  collider.physics!.writeHeightField('materials', region)
}

/** The physical materials of component `(x, z)` changed: its `collider`'s body made again with
 *  them, its heights and ranks kept. */
export function colliderMaterialsMoved(data: TerrainSamples, collider: Mesh, x: number, z: number) {
  const materials = colliderMaterials(data, componentRank(data.grid, x, z))
  collider.physics = { type: 'static', shape: { ...fieldOf(collider), materials } }
}
