// The material wall's last six bays (`material-wall.ts`, the bay's contract in
// `materialWallLobes.ts`): matter rather than a lobe — light through it, light from it, the
// furnace's balance, glints of geometry, cut-out and two-sided sheets, and maps made by code.
import type { ChartNode } from './chart.ts'
import {
  materialWallHue,
  materialWallMix,
  materialWallNode,
  paintOf,
  type MaterialWallBay,
  type MaterialWallCell,
  type MaterialWallKit,
} from './materialWallLobes.ts'

/** A leaf: a thin oval lit from both sides, which passes light through by its subsurface colour. */
const leaf = (kit: MaterialWallKit) =>
  materialWallNode(kit, kit.shapes.leaf, 'meshStandard', {
    color: 0x4c7a26,
    roughness: 0.6,
    side: 'double',
    shadingModel: 'twoSidedFoliage',
  })

/** A leaf's cell: what it lets through grows across, its roughness up. */
function paintLeaf(node: ChartNode, { u, v }: MaterialWallCell) {
  const m = paintOf(node)
  m.subsurfaceColor.set(materialWallMix(0x000000, 0xb8e44c, u))
  m.roughness = 0.3 + 0.6 * v
}

/** 7. Light through matter, a lamp behind the bay: thin leaves and thick blocks by turns. A leaf
 *  lets through more across; a block, of the subsurface-profile model, scatters farther across —
 *  its mean free path from 2 mm to 5 cm — and grows thicker up, from a tile to a brick. A thin
 *  block must glow through, a thick one only at its edges. */
const throughMatter: MaterialWallBay = {
  name: 'Light through matter',
  back: 'open',
  ledges: false,
  make: (kit, k) =>
    k % 2
      ? materialWallNode(kit, kit.shapes.block, 'meshStandard', {
          color: 0xe9d7c1,
          roughness: 0.5,
          shadingModel: 'subsurfaceProfile',
          subsurfaceOpacity: 1,
        })
      : leaf(kit),
  paint(node, cell) {
    if (cell.k % 2 === 0) return paintLeaf(node, cell)
    paintOf(node).subsurfaceProfile = {
      burley: true,
      surfaceAlbedo: [0.92, 0.76, 0.6],
      meanFreePathColor: [1, 0.45, 0.25],
      meanFreePathDistance: 0.2 + 4.8 * cell.u,
    }
    node.scale.z *= 0.15 + 1.6 * cell.v
  },
}

/** 8. Matter that glows: strips whose emissive strength climbs by decades, a tenth to a thousand,
 *  row after row from the bottom, the hue round the wheel across. Each must bloom more than the one
 *  before and keep its hue at its core, never clip to a flat white. */
const glow: MaterialWallBay = {
  name: 'Matter that glows',
  back: 'board',
  ledges: false,
  make: (kit) =>
    materialWallNode(kit, kit.shapes.strip, 'meshStandard', {
      color: 0x060606,
      roughness: 0.6,
      emissive: 0xffffff,
    }),
  paint(node, { u, k, side }) {
    const m = paintOf(node)
    m.emissive.set(materialWallHue(u, 0.85, 1))
    m.emissiveIntensity = 10 ** (-1 + (4 * k) / Math.max(1, side * side - 1))
  },
}

/** Only channel 1 of the light groups: no lamp of the studio reaches the furnace. */
export const FURNACE_GROUPS = { channel0: false, channel1: true, channel2: false }

/** 9. The furnace: white spheres in a closed box whose walls glow evenly, no lamp reaching them —
 *  roughness across, from mirror to matte, metalness up. A surface that keeps and loses no energy
 *  vanishes into the wall; one darker or brighter is an error of the surface model, or of the
 *  indirect light and the reflections that carry the walls' glow to it. */
const furnace: MaterialWallBay = {
  name: 'The furnace',
  back: 'furnace',
  ledges: false,
  make(kit) {
    const node = materialWallNode(kit, kit.shapes.sphere, 'meshStandard', { color: 0xffffff })
    node.lightGroups = FURNACE_GROUPS
    return node
  },
  paint(node, { u, v }) {
    const m = paintOf(node)
    m.roughness = u
    m.metalness = v
  },
}

/** 10. Glints at a distance: plates of fine sharp bumps and of fine V grooves by turns, of geometry,
 *  glossy, the roughness across and from metal to a white paint up. Near, the relief shows; far,
 *  many bumps fall in a pixel: the highlight must widen and stay still, never sparkle or crawl. */
const glints: MaterialWallBay = {
  name: 'Glints at a distance',
  back: 'board',
  ledges: false,
  make: (kit, k) =>
    materialWallNode(kit, k % 2 ? kit.shapes.grooves : kit.shapes.bumps, 'meshStandard', {
      color: 0xdcd6cc,
      metalness: 1,
      roughness: 0.1,
    }),
  paint(node, { u, v }) {
    const m = paintOf(node)
    m.roughness = 0.02 + 0.33 * u
    m.metalness = 1 - v
  },
}

/** 11. Cut-out and two-sided matter, a lamp behind: perforated brass sheets and leaves by turns. A
 *  sheet's holes are an alpha test of a picture made by code, which widen across as the threshold
 *  climbs, or holes of geometry where no picture can be made; its roughness grows up. Their edges
 *  must stay sharp and still; the leaves must glow from behind as from the front. */
const cutOut: MaterialWallBay = {
  name: 'Cut-out and two-sided matter',
  back: 'open',
  ledges: false,
  make: (kit, k) =>
    k % 2
      ? leaf(kit)
      : materialWallNode(kit, kit.shapes.sheet, 'meshStandard', {
          color: 0xc9a46a,
          metalness: 1,
          roughness: 0.35,
          side: 'double',
          ...(kit.maps && { map: kit.maps.holes, alphaTest: 0.5 }),
        }),
  paint(node, cell) {
    if (cell.k % 2) return paintLeaf(node, cell)
    const m = paintOf(node)
    if (m.map) m.alphaTest = 0.15 + 0.7 * cell.u
    m.roughness = 0.2 + 0.6 * cell.v
  },
}

/** 12. Maps made by code, where the page hands `texture`: a checker of colour, roughness in bands
 *  and a normal map of domes by turns, the metalness across and the roughness up — the bands scale
 *  it. A map must stay sharp near and fade evenly far, never shimmer. Without it, the spheres wear
 *  plain colours. */
const mapped: MaterialWallBay = {
  name: 'Maps made by code',
  back: 'board',
  ledges: true,
  make(kit, k) {
    const { maps } = kit
    const map = !maps
      ? { color: materialWallHue(k / 7, 0.4, 0.8) }
      : [{ map: maps.checker }, { roughnessMap: maps.bands }, { normalMap: maps.bumps }][k % 3]
    return materialWallNode(kit, kit.shapes.sphere, 'meshStandard', { color: 0xffffff, ...map })
  },
  paint(node, { u, v }) {
    const m = paintOf(node)
    m.metalness = u
    m.roughness = 0.1 + 0.9 * v
  },
}

/** The bays of matter, in the wall's order. */
export const MATERIAL_WALL_MATTER: readonly MaterialWallBay[] = [
  throughMatter,
  glow,
  furnace,
  glints,
  cutOut,
  mapped,
]
