// The one surface of the raster track's scene that both rasters draw (`rasterTrackPage.ts`), along edges its two halves share: a
// sheet whose left half is a relief the cut must keep — every vertex two centimetres from the next, raised by up to six — and whose
// right half is a fan of long flat triangles from the line between them to the sheet's right edge, its vertices on that line the
// relief's own. The relief's coarser levels carry an error that shows at this view, so its clusters keep triangles of a few pixels:
// the software raster's; the fan's triangles span half the sheet, so every cluster holding one is the hardware raster's whatever
// level the cut takes (`visibleWgsl.ts`, `rasteredInHardware`). Where its middle lies in the image (`seamBox`), and what a world
// drew there (`seamCounts`): the pixels each raster won, and the cracks — a pixel farther than both its neighbours across it by a
// twentieth, which no step of the relief makes and the wall behind the sheet, seen through it, does.
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import {
  BufferAttribute,
  indexList,
} from '../../../packages/sdk-core/src/world/buffer/attribute.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { Vector3 } from '../../../packages/sdk-core/src/world/math/vector3.ts'
import type { TargetReading } from './readings.ts'

/** The sheet's width and height, the step between two vertices of its relief and the most a vertex is raised, in metres. */
const WIDTH = 1.6,
  HEIGHT = 1,
  CELL = 0.02,
  RELIEF = 0.06
/** Where the sheet stands, facing the camera: up and left, a metre before the wall, nothing before it in the image. */
export const SEAM_AT: [number, number, number] = [-2.2, 1.5, -2]
/** The share of the sheet's width and height `seamBox` reads, about its middle: the silhouette stays out. */
const BOX = 0.7
/** How much farther than both its neighbours across a crack is: the wall a metre behind is a sixth farther. */
const CRACK = 0.95
/** The corners of the box `seamBox` reads, as signs about the sheet's centre. */
const QUARTERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const

/** A fixed value in [0, 1) for vertex `column`, `row`: the same in every world. */
function hash(column: number, row: number) {
  const s = Math.sin(column * 12.9898 + row * 78.233) * 43758.5453
  return s - Math.floor(s)
}

/** The sheet: its relief half a grid of `CELL`, the line it shares with the fan left in the plane; the fan from each step of that
 *  line to the right edge's middle, and the two corners. Faces +z, its texture coordinates the sheet's, as `geometry.plane`'s. */
export function seamSheet() {
  const columns = Math.round(WIDTH / 2 / CELL),
    rows = Math.round(HEIGHT / CELL)
  const positions: number[] = [],
    corners: number[] = []
  const at = (column: number, row: number) => row * (columns + 1) + column
  for (let row = 0; row <= rows; row++)
    for (let column = 0; column <= columns; column++) {
      const raised = column === columns ? 0 : RELIEF * hash(column, row)
      positions.push((column / columns - 1) * (WIDTH / 2), (row / rows - 0.5) * HEIGHT, raised)
    }
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const a = at(column, row),
        c = at(column + 1, row + 1)
      corners.push(a, at(column + 1, row), c, a, c, at(column, row + 1))
    }
  const middle = positions.length / 3
  positions.push(WIDTH / 2, 0, 0, WIDTH / 2, -HEIGHT / 2, 0, WIDTH / 2, HEIGHT / 2, 0)
  for (let row = 0; row < rows; row++) corners.push(at(columns, row), middle, at(columns, row + 1))
  corners.push(at(columns, 0), middle + 1, middle, at(columns, rows), middle, middle + 2)
  const uvs: number[] = []
  for (let k = 0; k < positions.length; k += 3)
    uvs.push(positions[k] / WIDTH + 0.5, positions[k + 1] / HEIGHT + 0.5)
  const sheet = geometry.createBuffer({
    position: new BufferAttribute(new Float32Array(positions), 3),
    uv: new BufferAttribute(new Float32Array(uvs), 2),
    index: indexList(corners),
  })
  return sheet.computeVertexNormals()
}

/** The pixel box, inclusive, an image of `size` shows the middle of the sheet in (`BOX` of its width and height about its centre,
 *  the line its halves share across it), through `world`'s camera: its view, its vertical field of view and the image's aspect. */
export function seamBox(world: ReturnType<typeof createWorld>, [width, height]: [number, number]) {
  const { camera } = world
  const view = camera.matrixWorldInverse,
    t = perspectiveSlope(camera.fov)
  const xs: number[] = [],
    ys: number[] = []
  for (const [sx, sy] of QUARTERS) {
    const [x, y, z] = SEAM_AT
    const p = new Vector3(x + (sx * BOX * WIDTH) / 2, y + (sy * BOX * HEIGHT) / 2, z)
    p.applyMatrix4(view)
    xs.push(((1 + p.x / (-p.z * t * (width / height))) * width) / 2)
    ys.push(((1 - p.y / (-p.z * t)) * height) / 2)
  }
  return {
    x0: Math.max(0, Math.ceil(minOf(xs))),
    x1: Math.min(width - 1, Math.floor(maxOf(xs))),
    y0: Math.max(0, Math.ceil(minOf(ys))),
    y1: Math.min(height - 1, Math.floor(maxOf(ys))),
  }
}

/** A box of `seamBox`. */
export type SeamBox = ReturnType<typeof seamBox>

/** What `reading` drew in `box`, its edge pixels apart: the pixels the software raster won and those the hardware raster won, and
 *  the cracks — a pixel nothing drew, or one farther than both its neighbours across by more than `CRACK` allows (the depth is
 *  reversed: farther is smaller) —, the first of them. */
export function seamCounts({ ids, depth, visibility, size }: TargetReading, box: SeamBox) {
  const [width] = size
  const depths = new Float32Array(depth.buffer, depth.byteOffset, depth.length)
  const counts = { software: 0, hardware: 0, cracks: 0, at: '' }
  for (let y = box.y0 + 1; y < box.y1; y++)
    for (let x = box.x0 + 1; x < box.x1; x++) {
      const i = y * width + x
      if (visibility[i] !== 0) counts[visibility[i] === ids[i] ? 'hardware' : 'software']++
      const across = (a: number, b: number) => depths[i] < CRACK * Math.min(depths[a], depths[b])
      if (visibility[i] !== 0 && !across(i - 1, i + 1) && !across(i - width, i + width)) continue
      if (counts.cracks++ === 0)
        counts.at = `(${x},${y}) depth ${depths[i]}, visibility ${visibility[i]}`
    }
  return { box, ...counts }
}

/** What `seamCounts` gives. */
export type SeamCounts = ReturnType<typeof seamCounts>
