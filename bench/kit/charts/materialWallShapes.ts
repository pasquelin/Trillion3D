// The shapes and the pictures the material wall's bays wear (`material-wall.ts`), all made by code:
// a plane cut into stripes or holes by the quads its triangle list keeps, plates of fine sharp bumps
// and of fine grooves displaced by hand, a leaf, and — where the page hands `texture` — a checker of
// colour, a map of roughness in bands, a map of bumps and a sheet's alpha of round holes. Each is
// made once and shared by every node that wears it.
import type { ChartEngine } from './chart.ts'
import { hypot2 } from '../../../packages/math/src/float/hypot.ts'
import { clamp } from '../../../packages/math/src/scalar/reals.ts'

type Texture = ReturnType<NonNullable<ChartEngine['texture']>['data']>
/** A list of vertices a page writes in place: a plane's positions. */
type Written = { readonly array: Float32Array; needsUpdate: boolean }

/** A unit plane of `columns` by `rows` quads, facing +z, keeping only the quads `kept` names: the
 *  builder lays two triangles a quad, quad after quad along each row (`GeometryBuilder.grid`). */
export function materialWallCutPlane(
  { plane }: ChartEngine['geometry'],
  columns: number,
  rows: number,
  kept: (column: number, row: number) => boolean,
) {
  const shape = plane(1, 1, columns, rows)
  const whole = shape.getIndex()!.array
  const left: number[] = []
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      if (!kept(column, row)) continue
      const first = 6 * (row * columns + column)
      for (let corner = 0; corner < 6; corner++) left.push(whole[first + corner]!)
    }
  return shape.setIndex(left)
}

/** A unit plane of `columns` by `rows` quads whose vertex `(i, j)` is pushed out along +z by
 *  `height(i, j)`, its normals made again: a relief of geometry, which no normal map smooths. */
function reliefPlane(
  { plane }: ChartEngine['geometry'],
  columns: number,
  rows: number,
  height: (i: number, j: number) => number,
) {
  const shape = plane(1, 1, columns, rows)
  const positions = shape.getAttribute('position') as unknown as Written
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++)
      positions.array[3 * (j * (columns + 1) + i) + 2] = height(i, j)
  positions.needsUpdate = true
  return shape.computeVertexNormals()
}

/** Bumps across a plate, one every two quads: a hundred sharp pyramids a side, each a third as high
 *  as it is wide. Seen from afar, many fall in a pixel: their highlight must widen, never sparkle. */
const BUMPS_A_SIDE = 100
/** Grooves across a plate, one every two quads: two hundred V cuts along y. */
const GROOVES = 200

/** A unit plate of `BUMPS_A_SIDE` bumps a side, facing +z. */
export const materialWallBumps = (geometry: ChartEngine['geometry']) => {
  const pitch = 1 / BUMPS_A_SIDE
  return reliefPlane(geometry, 2 * BUMPS_A_SIDE, 2 * BUMPS_A_SIDE, (i, j) =>
    i % 2 === 1 && j % 2 === 1 ? pitch / 3 : 0,
  )
}

/** A unit plate of `GROOVES` grooves, facing +z. */
export const materialWallGrooves = (geometry: ChartEngine['geometry']) =>
  reliefPlane(geometry, 2 * GROOVES, 1, (i) => (i % 2 === 1 ? -0.4 / GROOVES : 0))

/** A leaf: a disc drawn out to an oval, facing +z, about a unit cell's size. */
export const materialWallLeaf = ({ circle }: ChartEngine['geometry']) =>
  circle(0.5, 32).scale(0.62, 0.92, 1)

/** The side, in texels, of each picture made by code. */
const SIDE = 128

/** A picture of `SIDE` texels a side, `channels` a texel, each texel's values `texel(x, y)`, 0 to
 *  1, made bytes. */
function picture(
  texture: NonNullable<ChartEngine['texture']>,
  format: 'r' | 'rgba',
  texel: (x: number, y: number) => readonly number[],
) {
  const channels = format === 'r' ? 1 : 4
  const bytes = new Uint8Array(SIDE * SIDE * channels)
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const values = texel(x / SIDE, y / SIDE)
      for (let c = 0; c < channels; c++)
        bytes[(y * SIDE + x) * channels + c] = Math.round(255 * clamp(values[c]!, 0, 1))
    }
  return texture.data(bytes, SIDE, SIDE, format)
}

/** Distance of `(x, y)`, in a picture's fraction, from the centre of the nearest of `cells` by
 *  `cells` tiles, in a tile's fraction: 0 at a centre, about 0.7 at a corner. */
const fromTileCentre = (x: number, y: number, cells: number) =>
  hypot2(((x * cells) % 1) - 0.5, ((y * cells) % 1) - 0.5)

/** The pictures the textured shelf and the cut-out sheet wear. */
export interface MaterialWallMaps {
  /** A checker of two colours, eight squares a side: a colour map. */
  readonly checker: Texture
  /** Roughness in eight bands, from smooth to rough: a grey that scales the material's. */
  readonly bands: Texture
  /** Domes, eight a side, as a normal map of the tangent frame. */
  readonly bumps: Texture
  /** A sheet's alpha falling from its tiles' edges to their centres: an alpha test cuts round holes
   *  that widen with its threshold. */
  readonly holes: Texture
}

/** The pictures made by code (`MaterialWallMaps`), none where the page hands no `texture`. */
export function materialWallMaps(texture: ChartEngine['texture']): MaterialWallMaps | undefined {
  if (!texture) return undefined
  const checker = picture(texture, 'rgba', (x, y) =>
    (Math.floor(x * 8) + Math.floor(y * 8)) % 2 ? [0.85, 0.62, 0.18, 1] : [0.1, 0.28, 0.6, 1],
  )
  const bands = picture(texture, 'r', (_, y) => [0.1 + (0.9 * Math.floor(y * 8)) / 7])
  const bumps = picture(texture, 'rgba', (x, y) => {
    const dx = ((x * 8) % 1) - 0.5,
      dy = ((y * 8) % 1) - 0.5
    const inside = hypot2(dx, dy) < 0.4
    const [nx, ny] = inside ? [dx * 1.6, dy * 1.6] : [0, 0]
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))
    return [nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5, 1]
  })
  const holes = picture(texture, 'rgba', (x, y) => [0.78, 0.64, 0.4, 1.4 * fromTileCentre(x, y, 8)])
  return { checker, bands, bumps, holes }
}
