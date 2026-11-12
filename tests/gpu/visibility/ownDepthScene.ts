// The scenes of the own-depth proof (`ownDepthPage.ts`, `ownDepthCoplanarPage.ts`): a standard surface, a mesh placed in a world,
// the sheet whose graph pushes its depth, and each world's scene (`populate`).
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'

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
    // A finely cut strip over the floor, from under the camera (the hardware raster's, near) to the wall (the software one's): its
    // seams between the rasters.
    place(
      world,
      geometry.plane(1.5, 12, 96, 768).rotateX(-HALF_PI),
      surface('#40e0e0'),
      [0.6, -1.1, -3],
    )
  } else if (scene === 'fight') {
    // Software against hardware: a finely cut sheet on the wall, and a finely cut strip on the floor, from under the camera to the
    // wall, coplanar.
    place(world, geometry.plane(2.4, 1.8, 240, 180), surface('#e0e040'), [1.2, 0.8, -3])
    place(
      world,
      geometry.plane(1.5, 12, 96, 768).rotateX(-HALF_PI),
      surface('#40e0e0', undefined, true),
      [0.6, -1.2, -3],
    )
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
    const stripes = surface('#e0e040', (g) =>
      g.output(
        'opacityMask',
        g.frac(g.multiply(g.componentMask(g.texCoord(), 'r'), g.constant(6))),
      ),
    )
    place(world, geometry.plane(2.4, 1.6), stripes, [0.2, -0.2, 0.2], [0.15, -0.35, 0])
    // Through the far box.
    if (scene === 'offset')
      place(world, geometry.plane(2.2, 2.2), pushed(), [-0.6, 0.1, -1.3], [-HALF_PI / 3, 0.2, 0])
    // Finely cut, before the wall and over the floor, from under the camera to the wall: the software raster draws them where their
    // triangles project small, the hardware one near.
    if (scene === 'software') {
      place(
        world,
        geometry.plane(2, 1.5, 200, 150),
        surface('#e0a040'),
        [1.4, 0.9, -2.5],
        [0, -0.3, 0],
      )
      place(
        world,
        geometry.plane(1.5, 12, 96, 768).rotateX(-HALF_PI),
        surface('#40e0e0'),
        [-1.6, -1.1, -3],
      )
    }
  }
  world.scene.add(light.hemisphere({ color: '#ffffff', groundColor: '#404040', intensity: 1 }))
  world.camera.set({ position: [0.3, 0.4, 3], target: [-0.1, 0, -1], fov: 50 })
}
