import type { MaterialGraph } from '../../world/material/graph/api.ts'
import { DECAL_BLENDS, type DecalBlend } from '../../world/material/decalMaterial.ts'
import {
  IDENTITY_MATRIX,
  checkPlaced,
  volumeRefusal,
  type VolumeRefusal,
} from '../volume/objectFields.ts'

/**
 * A DECAL OF THE SCENE (`SceneDecal`, Unreal's deferred decal): a placed box projected along its
 * own `-z` onto the opaque surfaces inside it, its outputs laid over theirs before they are lit
 * (`../../world/material/decalMaterial.ts`). A mesh whose material is of the decal domain is one
 * (`material.deferredDecal`); a host declares one too (`addDecal`). It costs only the pixels its
 * box covers on the screen, and a scene without one pays nothing.
 */

/** What a vector of three numbers is. */
type Vec3 = readonly [number, number, number]

/** A decal, as a host declares it. */
export interface SceneDecal {
  /** Its name; unique among the decals. */
  id: string
  /** Its place: sixteen numbers, column-major, its own space to the world's, metres. The identity
   *  by default. */
  matrix?: readonly number[]
  /** The corners of its box in its own space, metres: `[-0.5, -0.5, -0.5]` and `[0.5, 0.5, 0.5]` by
   *  default. */
  boundsMin?: Vec3
  boundsMax?: Vec3
  /** The colour it lays where it has no graph, linear, each channel in [0, 1]: white by default. */
  color?: Vec3
  /** The opacity it lays its outputs by where it has no graph, in [0, 1]: 1 by default. */
  opacity?: number
  /** The light it adds where it has no graph, linear, 0 or more: black by default. */
  emissive?: Vec3
  /** How it lays its outputs over the surfaces (`DECAL_BLENDS`): `'normal'` by default. */
  blend?: DecalBlend
  /** Which of two decals over one pixel is laid last, over the other: the greater; 0 by default,
   *  ties in the order they were added (the reference's `SortOrder`). */
  sortOrder?: number
  /** A graph of the decal domain (`material.graph('deferredDecal')`) that computes, at each
   *  pixel of a surface inside the box, the outputs it lays (`DECAL_OUTPUTS`) in place of the
   *  plain ones. */
  graph?: MaterialGraph
}

/** A decal with every field set and held to its range. */
export interface ResolvedDecal {
  id: string
  matrix: readonly number[]
  boundsMin: Vec3
  boundsMax: Vec3
  color: Vec3
  opacity: number
  emissive: Vec3
  blend: DecalBlend
  sortOrder: number
  /** Its graph, and the graph's version when it was resolved: a write to the graph changes the
   *  record, which tells the frame to read it again (`sameGraphedObject`). */
  graph?: MaterialGraph
  graphVersion?: number
}

const refuse: VolumeRefusal = volumeRefusal('INVALID_SCENE_DECAL', 'decal')

/** Three finite numbers, each at least `least` and, where given, at most `most`, else refused. */
function vector(id: string, name: string, value: unknown, least = -Infinity, most = Infinity) {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    !value.every((x) => Number.isFinite(x) && x >= least && x <= most)
  )
    refuse(id, `${name} expects three finite numbers in [${least}, ${most}]`)
  return [value[0], value[1], value[2]] as Vec3
}

/** A finite number in [`least`, `most`], else refused. */
function number(id: string, name: string, value: unknown, least: number, most: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < least || value > most)
    refuse(id, `${name} expects a finite number in [${least}, ${most}]`)
  return value
}

/** The graph a decal wears, which must be one of the decal domain. */
function decalGraph(id: string, graph: MaterialGraph | undefined) {
  if (!graph) return undefined
  if (!graph.isMaterialGraph || graph.domain !== 'deferredDecal')
    refuse(id, 'graph expects a graph of the decal domain (material.graph)')
  return { graph, graphVersion: graph.version }
}

/**
 * The decal `decal` declares with every field set: the identity placement, the box of a metre
 * around the origin, white, opaque and black where it names none, its box's corners in order.
 * @throws EngineError `INVALID_SCENE_DECAL` naming the field that is not what it expects.
 */
export function resolveDecal(decal: SceneDecal): ResolvedDecal {
  const { id, matrix = IDENTITY_MATRIX, blend = 'normal' } = decal
  checkPlaced(refuse, id, matrix)
  const a = vector(id, 'boundsMin', decal.boundsMin ?? [-0.5, -0.5, -0.5])
  const b = vector(id, 'boundsMax', decal.boundsMax ?? [0.5, 0.5, 0.5])
  if (a.some((x, axis) => x === b[axis])) refuse(id, 'its box has no extent along an axis')
  if (!DECAL_BLENDS.includes(blend)) refuse(id, `blend expects ${DECAL_BLENDS.join(' or ')}`)
  return {
    id,
    matrix: [...matrix],
    boundsMin: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
    boundsMax: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
    color: vector(id, 'color', decal.color ?? [1, 1, 1], 0, 1),
    opacity: number(id, 'opacity', decal.opacity ?? 1, 0, 1),
    emissive: vector(id, 'emissive', decal.emissive ?? [0, 0, 0], 0),
    blend,
    sortOrder: number(id, 'sortOrder', decal.sortOrder ?? 0, -Infinity, Infinity),
    ...decalGraph(id, decal.graph),
  }
}
