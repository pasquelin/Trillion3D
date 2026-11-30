/**
 * FAR DISTRICT (#1604): the HLOD of a streamed open world, from the kerb at the eye to a far shore
 * two kilometres away. A district modelled in code alone, on a grid of 128 m cells
 * (`farDistrictCells.ts`), stands in the world at once, drawn by the run-time cuts and the run-time
 * assemblies that merge its quiet cells: the chart in a headless world, and its fallback
 * everywhere. Where the page hands the model compiler and its answer to a folder held in memory,
 * the same district is compiled in the page with three HLOD levels and the cells' own grid, then
 * stands in its place once drawn (`farDistrictCompile.ts`): the real change from cells to proxies.
 *
 * The compile's size: at the load a page opens at, about 880 000 source triangles (the test holds
 * it), near the million a page may compile in its 3 GiB in a time a reader waits for — the long
 * district the site cooks natively holds 1.26 million. The higher loads are drawn made by code,
 * never compiled.
 *
 * Its bays, each legible from the street:
 * 1. The cells: each wears its own strong colour, no two neighbours alike, so a proxy standing for
 *    the wrong cell or a cell that failed to arrive is seen at once; each cell's ground is its own
 *    slab.
 * 2. Seams: a wall with a rail, an arcade, the centre line and a stripe across each cell, each cut
 *    at the borders and met there by the next cell's — no step, gap or hole where a real cell meets
 *    a proxy.
 * 3. The change itself: blocks of flats with every window framed, fins 3 cm thin to 2 m deep,
 *    balconies of 3 cm balusters, signs: the moment a proxy takes the cell's place is a loss of
 *    relief or a pop.
 * 4. Proxies in the light: three glass towers 240 m tall cast their shadows half the street long
 *    under a low sun; glass and a still lake reflect the far cells; a bright orange block far down
 *    tints the white plaza beside it.
 * 5. Merged insides: houses of 20 cm walls whose rooms are lit and coloured, seen through windows —
 *    a proxy must not leak that light or show its inside out.
 * 6. Matter after merging: matte, metal, glass and light-giving surfaces in every cell — a proxy
 *    keeps each one's look, not their average.
 * 7. Thin things a proxy drops first: lamp posts, the kerb's railing, masts, trees of loose leaves.
 * 8. Movers among the still: cars of blocks driving the street both ways, in no cell and no proxy.
 * 9. The far end: past the lake, a skyline and a test card facing the street — bars of halving
 *    pitch and a star of spokes — to read what the far level keeps.
 *
 * Stations: the kerb, down the whole street; a slow walk along it; a fast drive to the quay, the
 * cells arriving on time or not; a cut to the far shore, looking back over the lake at the
 * district; a cut to a tower's top over the district; low on the quay, on the reflections; and at
 * the border between two cells, where the change is pulled close with the view distance.
 *
 * The load is the rows of cells on each side of the street, one to six, and the tiers of relief on
 * the façades, up to four. Its own settings: the view — the image as drawn, or the HLOD, the level
 * of detail, the clusters, the screen error, the triangles or the x-ray at work — and the view
 * distance, which scales the streaming grids' ranges (`worldStreamingRangeScale`), where the change
 * from cells to proxies happens, and the cut's screen error by its inverse (`pixelError`), where
 * the run-time levels and merges change: the cut's draw distance scale moves neither, no part of
 * the district naming a draw distance. Both are written only once the reader moves the slider, the
 * preset's own till then. No quality setting is set: the sky is the street's plain blue and the
 * exposure fixed, as every street chart's (`stage`).
 */
import { turned, type Vec3 } from './chart.ts'
import { hardChart, type Station } from './hard.ts'
import { SKY, stage } from './room.ts'
import { MOST_ROWS, TIERS, farDistrictCells } from './farDistrictCells.ts'
import { farDistrictCompile } from './farDistrictCompile.ts'
import { CARD_Z, QUAY, farDistrictCars, farDistrictEnds } from './farDistrictFar.ts'
import { farDistrictPaints, farDistrictShapes } from './farDistrictShapes.ts'

/** The views the reader may choose, each the engine's view mode it shows. */
const VIEWS = {
  asDrawn: 'beauty',
  hlod: 'hlod',
  lod: 'lod',
  clusters: 'clusters',
  screenError: 'screen-error',
  triangles: 'triangles',
  xray: 'xray',
} as const
type View = keyof typeof VIEWS

/** Where the low sun stands, its light falling toward the origin from behind the left side. */
const SUN_AT: Vec3 = [-900, 320, -1000]
/** The border between the third and fourth cells along the street. */
const BORDER = -3 * 128

const STATIONS: readonly Station[] = [
  // The kerb, down the whole street; then a slow walk along it, 60 m in 40 s.
  { eye: [9, 1.6, 6], target: [0, 8, QUAY], stand: 6, glide: 40 },
  // A fast drive to the quay: 1.6 km in 14 s.
  { eye: [9, 1.7, -54], target: [0, 6, QUAY], stand: 2, glide: 14 },
  // At the quay, then a cut to the far shore.
  { eye: [3, 1.4, QUAY + 60], target: [0, 20, CARD_Z], stand: 4, glide: 0 },
  // The far shore, looking back over the lake at the district; then a cut to a tower's top.
  { eye: [-160, 2, CARD_Z + 8], target: [0, 30, -900], fov: 30, stand: 5, glide: 0 },
  { eye: [86, 246, -4.5 * 128], target: [-60, 0, -1100], fov: 60, stand: 5, glide: 6 },
  // Low on the quay, on the lake's reflections of the skyline and the card.
  { eye: [-40, 0.8, QUAY - 2], target: [20, 12, CARD_Z], stand: 5, glide: 6 },
  // At a border between two cells, the wall, the arcade and the stripes crossing it.
  { eye: [-6, 1.7, BORDER + 14], target: [40, 6, BORDER], fov: 50, stand: 6, glide: 4 },
]

export const farDistrict = hardChart({
  id: 'far-district',
  title: 'HLOD: a district from the kerb to the far shore',
  shows:
    'A district of coloured cells along a street two kilometres long, to a lake and a far shore. Its cells change for their proxies as they recede.',
  right:
    'Every cell keeps its colour, relief fades with distance without a pop, and no seam or hole opens at a cell border. Far shadows, reflections and lit rooms stay as near ones show them.',
  stations: STATIONS,
  load: [1, MOST_ROWS, 2],
  settings: { view: Object.keys(VIEWS) as View[], viewDistance: [0.05, 2, 1, 0.05] },
  build(world, engine) {
    const { light, math, object } = engine
    stage(world, math, SKY)
    const sun = light.directional({
      color: '#fff3dc',
      intensity: 3,
      castShadow: true,
      position: [...SUN_AT],
    })
    const sky = light.hemisphere({ color: '#dfe8f2', groundColor: '#8a8478', intensity: 1 })
    // The district made by code, under one root: what is exported and compiled; the cars and the
    // lights stand beside it, never compiled.
    const root = object.group()
    const movers = object.group()
    world.scene.add(root, movers, sun, sky)
    const shapes = farDistrictShapes(engine),
      paints = farDistrictPaints(engine)
    farDistrictEnds(root, engine, shapes, paints)
    const cells = farDistrictCells(root, engine, shapes, paints)
    const compiled = farDistrictCompile(world, engine, root)
    return {
      lights: [sun],
      lay(load) {
        cells.lay(load, Math.min(load, TIERS))
        compiled.laid(load)
      },
      animate: farDistrictCars(engine, movers),
      told(values, key) {
        if (turned(key, 'view')) world.diagnostic.mode = VIEWS[values.view as View] ?? 'beauty'
        if (key !== 'viewDistance') return
        const scale = Number(values.viewDistance)
        world.worldStreaming = { worldStreamingRangeScale: scale }
        world.pixelError = 1 / scale
      },
    }
  },
})
