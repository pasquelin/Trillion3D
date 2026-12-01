// The material wall's bays (`material-wall.ts`), what each bay is and the first six of them: the
// surface's lobes, each shelf a grid that varies two parameters of one, every cell wearing a
// material of its own. A bay makes one node a cell (`make`), at the size of a unit cell, and writes
// its cell's two parameters into that node's material (`paint`) each time the wall is laid: a
// denser grid repaints the nodes it keeps, so the nodes are made once.
import { lerp } from '../../../packages/math/src/scalar/reals.ts'
import type { ChartEngine, ChartNode } from './chart.ts'
import type { MaterialWallMaps } from './materialWallShapes.ts'

type Geometry = ReturnType<ChartEngine['geometry']['plane']>
/** The material a node wears, written by name. */
type MaterialWallPaint = ReturnType<ChartEngine['material']['meshPhysical']>

/** What a bay makes its nodes of: the families, the shapes made once, the pictures made by code
 *  where the page hands `texture`. */
export interface MaterialWallKit {
  readonly engine: ChartEngine
  readonly shapes: Readonly<
    Record<
      | 'sphere'
      | 'disc'
      | 'strip'
      | 'block'
      | 'leaf'
      | 'bumps'
      | 'grooves'
      | 'sheet'
      | 'panel'
      | 'stripes',
      Geometry
    >
  >
  readonly maps?: MaterialWallMaps
}

/** A cell of a bay's grid: its two parameters, 0 to 1 across (`u`) and up (`v`), its rank in the
 *  bay `k` (row after row from the bottom) and the grid's side `side`. */
export interface MaterialWallCell {
  readonly u: number
  readonly v: number
  readonly k: number
  readonly side: number
}

/** What stands behind a bay's grid: a dark board, a white card striped black that a refraction
 *  bends, nothing and a lamp behind (`open`), or the furnace's closed white box. */
type MaterialWallBack = 'board' | 'card' | 'open' | 'furnace'

/** One bay of the wall. */
export interface MaterialWallBay {
  readonly name: string
  readonly back: MaterialWallBack
  /** Whether its rows stand on ledges: the shelves of spheres do, what hangs does not. */
  readonly ledges: boolean
  /** The node of the cell of rank `k`, at a unit cell's size, centred, facing +z. */
  make(kit: MaterialWallKit, k: number): ChartNode
  /** Writes `cell`'s parameters into `node`, placed and scaled to its cell already. */
  paint(node: ChartNode, cell: MaterialWallCell): void
}

/** The material `node` wears, written by name. */
export const paintOf = (node: ChartNode) => node.material as MaterialWallPaint

/** A colour of hue `h` (0 to 1, round the wheel), saturation `s` and value `l`, as a number. */
export function materialWallHue(h: number, s = 0.75, l = 0.9) {
  const channel = (n: number) => {
    const k = (n + h * 6) % 6
    return l - l * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  const byte = (n: number) => Math.round(255 * channel(n))
  return (byte(5) << 16) | (byte(3) << 8) | byte(1)
}

/** The colour `t` of the way from `a` to `b`, both numbers, channel by channel. */
export function materialWallMix(a: number, b: number, t: number) {
  let mixed = 0
  for (const shift of [16, 8, 0]) {
    const from = (a >> shift) & 255,
      to = (b >> shift) & 255
    mixed |= Math.round(lerp(from, to, t)) << shift
  }
  return mixed
}

/** A node of `shape` wearing a material of `kind` made from `parameters`, its own. */
export function materialWallNode(
  { engine }: MaterialWallKit,
  shape: Geometry,
  kind: 'meshStandard' | 'meshPhysical',
  parameters: Record<string, unknown>,
) {
  return engine.object.mesh(shape, engine.material[kind](parameters))
}

/** A bay of spheres of `kind` made from `parameters`, each painted by `paint`. */
const sphereBay = (
  name: string,
  kind: 'meshStandard' | 'meshPhysical',
  parameters: Record<string, unknown>,
  paint: (material: MaterialWallPaint, cell: MaterialWallCell) => void,
  back: MaterialWallBack = 'board',
): MaterialWallBay => ({
  name,
  back,
  ledges: true,
  make: (kit) => materialWallNode(kit, kit.shapes.sphere, kind, parameters),
  paint: (node, cell) => paint(paintOf(node), cell),
})

/** 1. Roughness across against metalness up: from matte paint to mirror metal. The classic grid;
 *  its smooth corner is where a lobe's energy and the reflections' sharpness break first. */
const roughMetal = sphereBay(
  'Roughness against metalness',
  'meshStandard',
  { color: 0xd6cfc4 },
  (m, { u, v }) => {
    m.roughness = u
    m.metalness = v
  },
)

/** 2. A clear coat's strength across against its roughness up, over a rough red base: the two
 *  lobes must add, the coat never brightening the base past what lights it. */
const clearCoat = sphereBay(
  'Clear coat',
  'meshPhysical',
  { color: 0x8c1f1a, roughness: 0.7 },
  (m, { u, v }) => {
    m.clearcoat = u
    m.clearcoatRoughness = v
  },
)

/** 3. A sheen's colour round the wheel across against its roughness up, on a dark cloth: a fuzz at
 *  the rim that must not glow at the centre. */
const sheen = sphereBay(
  'Sheen',
  'meshPhysical',
  { color: 0x23222e, roughness: 0.85, sheen: 1 },
  (m, { u, v }) => {
    m.sheenColor = materialWallHue(u)
    m.sheenRoughness = 0.05 + 0.95 * v
  },
)

/** 4. Anisotropy's strength across against its rotation up, on brushed metal: discs face on, whose
 *  tangent frame is the cap's, and spheres, whose frame turns round the pole — a highlight must
 *  stretch along the brushing, never tear where the frame is rebuilt. */
const anisotropy: MaterialWallBay = {
  name: 'Anisotropy',
  back: 'board',
  ledges: true,
  make: (kit, k) =>
    materialWallNode(kit, k % 2 ? kit.shapes.disc : kit.shapes.sphere, 'meshPhysical', {
      color: 0xc3c7cd,
      metalness: 1,
      roughness: 0.3,
    }),
  paint(node, { u, v }) {
    const m = paintOf(node)
    m.anisotropy = u
    m.anisotropyRotation = v * Math.PI
  },
}

/** 5. Iridescence's film thickness across against its index up, on a dark dielectric and on a gold
 *  metal by turns. The engine has no thin-film lobe: each sphere must show its base alone, and the
 *  world says once by name that it draws it without. */
const iridescence: MaterialWallBay = {
  name: 'Iridescence',
  back: 'board',
  ledges: true,
  make: (kit, k) =>
    materialWallNode(
      kit,
      kit.shapes.sphere,
      'meshPhysical',
      k % 2
        ? { color: 0xb08d57, metalness: 1, roughness: 0.2, iridescence: 1 }
        : { color: 0x1b1b22, metalness: 0, roughness: 0.15, iridescence: 1 },
    ),
  paint(node, { u, v }) {
    const m = paintOf(node)
    m.iridescenceThicknessRange = [100, 100 + 800 * u]
    m.iridescenceIOR = 1 + 1.3 * v
  },
}

/** 6. Transmission: the index of refraction across, from 1, which bends nothing, to 2.4, a diamond's;
 *  the thickness up, and the attenuation's colour with it from clear to a deep teal. Each sphere
 *  stands before a card striped black: the stripes must turn over and magnify as the index grows,
 *  never smear or tear at the rim. */
const transmission = sphereBay(
  'Transmission',
  'meshPhysical',
  { color: 0xffffff, roughness: 0.03, transmission: 1, attenuationDistance: 0.4 },
  (m, { u, v }) => {
    m.ior = 1 + 1.4 * u
    m.thickness = 0.05 + 0.95 * v
    m.attenuationColor = materialWallMix(0xffffff, 0x0f7f86, v)
  },
  'card',
)

/** The bays of the surface's lobes, in the wall's order. */
export const MATERIAL_WALL_LOBES: readonly MaterialWallBay[] = [
  roughMetal,
  clearCoat,
  sheen,
  anisotropy,
  iridescence,
  transmission,
]
