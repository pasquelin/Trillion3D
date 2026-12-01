/**
 * DENSE GEOMETRY (#1604): the level of detail of dense meshes, from a hand's width to the horizon.
 * A wide open landscape under a sun, real sizes, every content made by code: each is cut once, with
 * its coarser levels, in a page worker (`refinable`,
 * `packages/sdk-browser/src/session/world/cutContent.ts`) — an opaque surface of faces, no skin, morph nor wave; each a few hundred thousand triangles —,
 * its coarse roots joining and its finer pages streamed under the geometry budget, as a compiled
 * scene's are. The cut follows `world.pixelError`, so detail must change everywhere at
 * once, continuously, as the camera moves. The bays, each a case known to break it:
 *
 * - The avenue, down −z from the origin: four rows — a sphere pushed in and out by noise, a torus
 *   knot cut fine, a lathe of many sharp rings, a relief wall of sharp ridges — repeated at 31 stops
 *   from 2 m to 5 km, so one content is seen at every size at once; its far end is the triangles
 *   under a pixel (`denseGeometryAvenue.ts`).
 * - Cracks, west: a 30 m wavy sheet and a great noise sphere of 6 m that fill the screen as the
 *   camera glides low across their detail thresholds: no hole between two patches, no shimmer on
 *   their borders.
 * - Popping: a knot turning slowly where the camera dollies toward it and away: detail must arrive
 *   without a visible step.
 * - Seams, by the avenue's head: a sphere whose halves wear two materials, a box of hard edges, at
 *   6, 40 and 160 m: the edges must stay where they are as detail falls.
 * - Thin and disconnected, east: a tree of 8000 separate leaves, a bush of 4 mm twigs — tubes, since
 *   lines get no levels —, grass of blades: what thins or vanishes when simplified, near and far.
 * - Thin walls and stacked layers, east: a hollow box and a bowl of 1 cm walls from 6 to 300 m, which
 *   must keep their volume; a hundred sheets 4 mm apart and twelve nested shells, whose hidden
 *   layers must not be paid for.
 * - Huge counts: the avenue's first sphere laid 8000 times a load by `object.instanced`, each
 *   placement culled and its detail chosen on its own, west; 256 distinct small rocks a load, under
 *   a thousand triangles each, which the run-time assemblies may merge cell by cell, east.
 * - Very large and very small: a kilometre wall 150 m east, a ground of fine relief beside it with
 *   pebbles of 1 to 4 cm and bolts of a centimetre on it (`denseGeometryBays.ts`).
 *
 * The stations: the whole landscape from a height; a hand's width from the great sphere, then a
 * glide low across the wavy sheet; the slow dolly toward the turning knot, and slowly away from it to
 * the grass; low through the grass and the leaves; down the avenue to the horizon from its head; a
 * fast long travel 2.4 km down it, detail arriving on time; a cut to its far end looking back, and a
 * cut back to the height.
 *
 * The load is the count of variants of each avenue kind — 4 distinct dense contents a load —, the
 * boulders laid, 8000 a load, and the small distinct rocks, 256 a load. Its own settings: `view`, the
 * image as drawn or a view of the cut at work (`world.diagnostic.mode`: the level, the cluster, the
 * screen error, the x-ray of what the cut submitted, the triangles, the wireframe, the HLOD); the
 * cut's `pixelError`, written only once moved, the preset's till then; `freezeCut`, the cut held at
 * its camera while the camera moves on, so what was chosen far away is seen close
 * (`world.diagnostic.freeze`). No quality setting is set: the sky is the scene's, its air, light and
 * height fog for the horizon, its sun this chart's own light so the `shadows` switch reaches it.
 */
import { madeOnce, turned, type ChartNode, type Vec3 } from './chart.ts'
import { avenueDepth, denseGeometryLoaded, MOST_LOAD } from './denseGeometryAvenue.ts'
import { CRACK_SPHERE_AT, denseGeometryBays, TREE_AT, TURNTABLE_AT } from './denseGeometryBays.ts'
import { denseGeometryKit, type DenseShape } from './denseGeometryMake.ts'
import { denseGeometryPushed } from './denseGeometryNoise.ts'
import { CRACK_PUSH } from './denseGeometryShapes.ts'
import { hardChart, type Station } from './hard.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { hypot3 } from '../../../packages/math/src/float/hypot.ts'

/** The views of the `view` setting, by option: the image as drawn, then the cut at work. */
const VIEWS: Readonly<Record<string, string>> = {
  asDrawn: 'beauty',
  lod: 'lod',
  clusters: 'clusters',
  screenError: 'screen-error',
  xray: 'xray',
  triangles: 'triangles',
  wireframe: 'wireframe',
  hlod: 'hlod',
}

/** The eye a hand's width, 10 cm, off the great sphere's surface, a little above its middle. */
function handsWidth(): Vec3 {
  const [x, y, z] = [0, 0.08, 1].map((c) => c / hypot3(0, 0.08, 1)) as [number, number, number]
  const off = denseGeometryPushed(CRACK_PUSH)(x, y, z) + 0.1
  return [CRACK_SPHERE_AT[0] + x * off, CRACK_SPHERE_AT[1] + y * off, CRACK_SPHERE_AT[2] + z * off]
}

const STATIONS: readonly Station[] = [
  // The whole landscape from a height: every bay, the avenue to the haze.
  { eye: [90, 140, 110], target: [0, 0, -160], fov: 50, glide: 5 },
  // A hand's width from the great sphere, then low across the wavy sheet.
  { eye: handsWidth(), target: CRACK_SPHERE_AT, fov: 60, glide: 8 },
  // The slow dolly toward the turning knot, from 75 m to a metre of it.
  { eye: [-20, 4.5, 25], target: TURNTABLE_AT, stand: 2, glide: 16 },
  // Close to the knot, then slowly away to the grass.
  { eye: [-20, 3.4, -46.2], target: TURNTABLE_AT, stand: 3, glide: 12 },
  // Low through the grass, under the leaves.
  { eye: [21, 0.3, 2], target: [TREE_AT[0], 2.5, TREE_AT[2]], fov: 55, glide: 4 },
  // Down the avenue from its head to the horizon; then the fast long travel down it.
  { eye: [0, 1.7, 4], target: [0, 1.2, -400], fov: 35, glide: 10 },
  // 2.4 km down, looking on: a cut from here to the far end.
  { eye: [0, 2.5, -2400], target: [0, 1.2, avenueDepth(30)], fov: 35, glide: 0 },
  // The far end looking back up the avenue: a cut back to the height.
  { eye: [4, 3, avenueDepth(30) - 150], target: [0, 1.5, 0], fov: 35, glide: 0 },
]

/** The turntable's turn, radians a second: slow, so the dolly reads the cut, not the motion. */
const TURN = 0.15

export const denseGeometry = hardChart({
  id: 'dense-geometry',
  title: 'Detail: dense meshes from a hand’s width to the horizon',
  shows:
    'A sunlit landscape of dense shapes made by code, seen from a hand’s width to five kilometres, with leaves, hollow walls, stacked sheets, huge crowds and seams. Detail must change everywhere at once as the camera moves.',
  right:
    'Detail arrives without a step, a hole or a shimmer, and leaves, thin walls and seams keep their shape far away. Frozen, the cut chosen far shows coarse up close.',
  stations: STATIONS,
  load: [1, MOST_LOAD, 2],
  settings: {
    view: Object.keys(VIEWS),
    pixelError: [0, 8, 1, 0.25],
    freezeCut: false,
  },
  build(world, engine) {
    const kit = denseGeometryKit(engine)
    world.scene.sky = { sun: false, clouds: false }
    const sun = engine.light.directional({
      intensity: 10,
      castShadow: true,
      position: [-300, 420, 260],
    })
    world.scene.add(sun)
    const ground = engine.geometry.plane(14_000, 14_000)
    kit.put(world.scene, ground, kit.paint('#6d7656', 0.95), [0, 0, -2000], [-HALF_PI, 0, 0])
    const shapes = madeOnce<DenseShape>()
    let loaded: ((load: number) => void) | undefined
    let turntable: ChartNode | undefined
    return {
      lights: [sun],
      lay(load) {
        // Every content is made at the first lay, not in `build`, and once.
        loaded ??= denseGeometryLoaded(world, kit, shapes)
        turntable ??= denseGeometryBays(world, kit, shapes)
        loaded(load)
      },
      animate(time) {
        if (turntable) turntable.rotation.y = TURN * time
      },
      told(values, key) {
        if (turned(key, 'view')) world.diagnostic.mode = VIEWS[String(values.view)] ?? 'beauty'
        // The preset's threshold till the slider is moved.
        if (key === 'pixelError') world.pixelError = Number(values.pixelError)
        if (turned(key, 'freezeCut')) world.diagnostic.freeze = values.freezeCut === true
      },
    }
  },
})
