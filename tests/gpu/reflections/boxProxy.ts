// The scene's faces of a frame of boxes (`boxFrame.ts`), for the rig's scene stage (`rigRuntime.ts`): each box that is not a mirror one
// face of twelve triangles, giving the radiance its lit colour is, so that a ray the screen cannot answer finds what the screen would show.
import type { Box } from '../../../packages/sdk-browser/src/lighting/reflections/boxes.fixture.ts'
import type { Block } from './boxFrame.ts'
import type { RigFace } from './rigRuntime.ts'
import { box, type Vec } from '../world/generatedShapes.ts'

/** The twelve triangles of the surface of `box`, nine floats each, in metres (`box` of the
 *  generated shapes, its corners named by rank). */
export function boxTriangles({ low, high }: Box) {
  const { positions, indices } = box(low as Vec, high as Vec)
  return Float32Array.from(indices.flatMap((i) => positions.slice(3 * i, 3 * i + 3)))
}

/** The faces of `blocks` that are not mirrors, in their order, each giving its colour. */
export function blockFaces(blocks: readonly Block[]): RigFace[] {
  return blocks
    .filter((block) => !block.mirror)
    .map(({ box, color }) => ({ triangles: boxTriangles(box), radiance: color }))
}
