// The scenes of the own-depth proof (`ownDepthPage.ts`, `ownDepthCoplanarPage.ts`): a standard surface, a mesh placed in a world,
// the sheet whose graph pushes its depth, the tiled sheets the software raster draws (`mosaic`), and each world's scene
// (`populate`).
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import {
  BufferAttribute,
  indexList,
} from '../../../packages/sdk-core/src/world/buffer/attribute.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'

/** The share of its cell a tile of `mosaic` covers along each side: the rest is the gap between two tiles. */
const TILE = 0.8
/** A tile's corners, as fractions of its sides, counter-clockwise seen from +z. */
const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const

/**
 * A sheet `width` by `height` in the plane z = 0, centred on the origin and facing +z with the texture coordinates of
 * `geometry.plane` (the sheet's, 0 to 1 across it), made of `columns` × `rows` tiles a gap apart: no two tiles share a corner.
 * A finely cut plane is no surface the software raster draws at rest: every reduction of a flat sheet whose coordinates follow
 * its plane costs nothing, so the cut draws the root of its coarser levels, exact, whose few long triangles the hardware raster
 * takes. A tile is joined to no other by an edge, and a collapse merges the two ends of an edge
 * (`../../../packages/geometry-rust/src/simplify/region/collapse.rs`): every triangle of every level lies within one tile, its edges
 * no longer than the tile's diagonal, and a tile's first collapse moves a corner off the line of one of its open edges or takes
 * its triangles, an error of more than half its side (`collapse/merge.rs`: the open edges' quadrics, the area touched). That error
 * shows on every tile nearer than half its side times the view's pixels per metre at depth one
 * (`../../../packages/sdk-browser/src/geometry/dag/shader/error.ts`, `errorShows`; 643 in these 800 × 600 views, so 19 metres
 * for tiles of six centimetres): the whole scene, so the cut keeps every tile, and the software raster draws those whose
 * cluster lies past the first two metres, where a diagonal projects under 32 pixels (`visibleWgsl.ts` there,
 * `rasteredInHardware`).
 */
export function mosaic(width: number, height: number, columns: number, rows: number) {
  const positions: number[] = [],
    uvs: number[] = [],
    corners: number[] = []
  const inset = (1 - TILE) / 2
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const first = positions.length / 3
      for (const [s, t] of CORNERS) {
        const u = (column + inset + TILE * s) / columns,
          v = (row + inset + TILE * t) / rows
        positions.push((u - 0.5) * width, (v - 0.5) * height, 0)
        uvs.push(u, v)
      }
      corners.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
  const normals = new Float32Array(positions.length)
  for (let k = 2; k < normals.length; k += 3) normals[k] = 1
  return geometry.createBuffer({
    position: new BufferAttribute(new Float32Array(positions), 3),
    normal: new BufferAttribute(normals, 3),
    uv: new BufferAttribute(new Float32Array(uvs), 2),
    index: indexList(corners),
  })
}

/** The strip the software raster draws over the floor, lying flat: 1.5 by 12 metres of tiles of six centimetres (`mosaic`), from
 *  under the camera to the wall and past it. */
export const strip = () => mosaic(1.5, 12, 20, 160).rotateX(-HALF_PI)

/** A world's scene (`populate`). */
export type OwnDepthScene = 'plain' | 'offset' | 'software' | 'tie' | 'fight'

/** A standard surface of `color`, drawn by both faces where it is a sheet (`wire` given) or `double`, its `graph` wired by `wire`. */
export function surface(
  color: string,
  wire?: (g: ReturnType<typeof material.graph>) => void,
  double = !!wire,
) {
  const standard = material.meshStandard({
    color,
    roughness: 0.8,
    side: double ? 'double' : 'front',
  })
  if (wire) {
    const g = material.graph('surface')
    g.output('baseColor', g.constant(0.6, 0.5, 0.4))
    wire(g)
    standard.graph = g
  }
  return standard
}

/** A mesh of `shape` and `paint` at `position`, turned by `rotation`, added to `world`. */
export function place(
  world: ReturnType<typeof createWorld>,
  shape: Parameters<typeof object.mesh>[0],
  paint: Parameters<typeof object.mesh>[1],
  position: [number, number, number],
  rotation: [number, number, number] = [0, 0, 0],
) {
  const mesh = object.mesh(shape, paint)
  mesh.position.set(...position)
  mesh.rotation.set(...rotation)
  world.scene.add(mesh)
  return mesh
}

/** Stripes along the first texture axis of graph `g`, `count` of them: the fraction of `count` times
 *  the axis, read by the rasters, which have no world position. */
export const stripesOf = (g: ReturnType<typeof material.graph>, count: number) =>
  g.frac(g.multiply(g.componentMask(g.texCoord(), 'r'), g.constant(count)))

/** A sheet of `stripesOf`'s `count` stripes, a third of each cut away. */
export const stripes = (count: number) =>
  surface('#e0e040', (g) => g.output('opacityMask', stripesOf(g, count)))

/** A sheet whose graph pushes its depth away by up to forty centimetres along its second texture axis: its depth is its graph's. */
export const pushed = () =>
  surface('#4060e0', (g) =>
    g.output('pixelDepthOffset', g.multiply(g.componentMask(g.texCoord(), 'g'), g.constant(0.4))),
  )

/** The scene of `scene`: the wall and the floor in every one. */
export function populate(world: ReturnType<typeof createWorld>, scene: OwnDepthScene) {
  place(world, geometry.plane(9, 7), surface('#8090a0'), [0, 0, -3])
  // A floor that runs under the camera and behind it: its triangles cross the near plane, cut there.
  place(world, geometry.plane(30, 30).rotateX(-HALF_PI), surface('#606060'), [0, -1.2, 0])
  if (scene === 'tie') {
    // The pushed sheet on a sheet of its plane, a later slot (a cutout one) that writes its own depth: where its push is nought,
    // they tie.
    place(world, geometry.plane(1.4, 1.4), surface('#e040e0'), [0.9, -0.2, -1.6], [-0.3, -0.3, 0])
    place(world, geometry.plane(1.4, 1.4), pushed(), [0.9, -0.2, -1.6], [-0.3, -0.3, 0])
    // A tiled strip over the floor, from under the camera (the hardware raster's, near) to the wall (the software one's): the two
    // rasters meet along it.
    place(world, strip(), surface('#40e0e0'), [0.6, -1.1, -3])
  } else if (scene === 'fight') {
    // Software against hardware: a tiled sheet on the wall, and a tiled strip on the floor, from under the camera to the wall,
    // coplanar.
    place(world, mosaic(2.4, 1.8, 32, 24), surface('#e0e040'), [1.2, 0.8, -3])
    place(world, strip(), surface('#40e0e0', undefined, true), [0.6, -1.2, -3])
  } else {
    place(world, geometry.box(1.6, 1.6, 1.6), surface('#c04040'), [-0.7, -0.1, -1.4], [0.3, 0.5, 0])
    const near = place(
      world,
      geometry.box(1.2, 1.2, 1.2),
      surface('#40c040'),
      [0.35, 0.15, -0.9],
      [-0.2, 0.9, 0.1],
    )
    // The near box's edges on its faces: lines draw on coplanar layer 1.
    const edges = object.lineSegments(
      geometry.edges(geometry.box(1.2, 1.2, 1.2)),
      material.line({ color: '#ffffff', linewidth: 3 }),
    )
    edges.position.copy(near.position)
    edges.rotation.copy(near.rotation)
    world.scene.add(edges)
    // Stripes: kept where the fraction of six times the first texture axis is at least the clip (a third).
    place(world, geometry.plane(2.4, 1.6), stripes(6), [0.2, -0.2, 0.2], [0.15, -0.35, 0])
    // Through the far box.
    if (scene === 'offset')
      place(world, geometry.plane(2.2, 2.2), pushed(), [-0.6, 0.1, -1.3], [-HALF_PI / 3, 0.2, 0])
    // Tiled, before the wall and over the floor, from under the camera to the wall: the software raster draws them where their
    // triangles project small, the hardware one near.
    if (scene === 'software') {
      place(world, mosaic(2, 1.5, 26, 20), surface('#e0a040'), [1.4, 0.9, -2.5], [0, -0.3, 0])
      place(world, strip(), surface('#40e0e0'), [-1.6, -1.1, -3])
    }
  }
  world.scene.add(light.hemisphere({ color: '#ffffff', groundColor: '#404040', intensity: 1 }))
  world.camera.set({ position: [0.3, 0.4, 3], target: [-0.1, 0, -1], fov: 50 })
}
