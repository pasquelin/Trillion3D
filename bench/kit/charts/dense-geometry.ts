/**
 * DENSE GEOMETRY (#1604): the level of detail of dense meshes, from a hand's width to the horizon.
 * A wide open landscape under a sun, real sizes, every content made by code: each is cut flat, then
 * again with its coarser levels in a page worker and swapped in (`refine`,
 * `packages/sdk-browser/src/session/world/cuts.ts`) — an opaque surface of faces, no skin, morph nor
 * wave; each at most 150 000 triangles at the least load, 260 000 past it, well under the million
 * a refinement holds alone (`REFINING_TRIANGLES`): many placements of few contents, since each
 * distinct content is a cut and a refinement of its own. The cut follows `world.pixelError`, so detail must change everywhere at
 * once, continuously, as the camera moves. The bays, each a case known to break it:
 *
 * - The avenue, down −z from the origin: up to four rows — a sphere pushed in and out by noise, a
 *   torus knot cut fine, a lathe of many sharp rings, a relief wall of sharp ridges — repeated at 31
 *   stops from 2 m to 5 km, one content a row, so one cut is seen at every size at once; its far end is the triangles
 *   under a pixel (`denseGeometryAvenue.ts`).
 * - Cracks, west: a 30 m wavy sheet and a great noise sphere of 6 m, 65 000 triangles each, that fill the screen as the
 *   camera glides low across their detail thresholds: no hole between two patches, no shimmer on
 *   their borders.
 * - Popping: a knot turning slowly where the camera dollies toward it and away: detail must arrive
 *   without a visible step.
 * - Seams, by the avenue's head: a sphere whose halves wear two materials, a box of hard edges, at
 *   6, 40 and 160 m: the edges must stay where they are as detail falls.
 * - Thin and disconnected, east: a tree of 8000 separate leaves in one content, a bush of 4 mm twigs — tubes, since
 *   lines get no levels —, grass of 12 000 blades in one content placed nine times: what thins or vanishes when simplified, near and far.
 * - Thin walls and stacked layers, east: a hollow box and a bowl of 1 cm walls from 6 to 300 m, which
 *   must keep their volume; a hundred sheets 4 mm apart and twelve nested shells, whose hidden
 *   layers must not be paid for.
 * - Huge counts: a noise sphere of 40 000 triangles laid by `object.instanced`, each placement culled
 *   and its detail chosen on its own, west; small rocks of 400 triangles as plain meshes over a
 *   handful of contents, which the run-time assemblies may merge cell by cell, east — they leave
 *   instanced meshes out.
 * - Very large and very small: a kilometre wall 150 m east, a ground of fine relief beside it with
 *   300 pebbles of 1 to 4 cm, four contents instanced, and 200 bolts of a centimetre,
 *   one content instanced (`denseGeometryBays.ts`).
 *
 * The stations: the whole landscape from a height; a hand's width from the great sphere, then a
 * glide low across the wavy sheet; the slow dolly toward the turning knot, and slowly away from it to
 * the grass; low through the grass and the leaves; down the avenue to the horizon from its head; a
 * fast long travel 2.4 km down it, detail arriving on time; a cut to its far end looking back, and a
 * cut back to the height.
 *
 * The load runs from 1, which the page opens at, to 6; measured headless, by the distinct geometries,
 * their triangles and the triangles placed, each mesh's times its instances:
 *
 * - 1: two avenue rows of one 123 000-triangle content each, the crowd at 300, 48 rocks over 8
 *   contents, every fixed bay — 31 geometries, 0.82 M triangles, 21 M placed, laid in 0.25 s.
 * - 2: the lathe row, the crowd at 700, 96 rocks over 12 — 36, 0.95 M, 41 M.
 * - 3: the relief row, the crowd at 1600, 192 rocks over 18 — 43, 1.07 M, 80 M.
 * - 4 to 6: one finer variant of 260 000 triangles more a row, alternating along its stops; the
 *   crowd at 3600, 8000, 18 000; the rocks doubled, their contents half as many again — at 6, 97
 *   geometries, 4.2 M triangles, 743 M placed, more than a frame holds, laid in under a second.
 *
 * Its own settings: `view`, the
 * image as drawn or a view of the cut at work (`world.diagnostic.mode`: the level, the cluster, the
 * screen error, the x-ray of what the cut submitted, the triangles, the wireframe, the HLOD); the
 * cut's `pixelError`, written only once moved, the preset's till then; `freezeCut`, the cut held at
 * its camera while the camera moves on, so what was chosen far away is seen close
 * (`world.diagnostic.freeze`). No quality setting is set: the sky is the scene's, its air, light and
 * height fog for the horizon, its sun this chart's own light so the `shadows` switch reaches it.
 */
import type { Vec3 } from './chart.ts'
import { turned } from './chart.ts'
import { avenueDepth, denseGeometryLoaded, MOST_LOAD } from './denseGeometryAvenue.ts'
import { CRACK_SPHERE_AT, denseGeometryBays, TREE_AT, TURNTABLE_AT } from './denseGeometryBays.ts'
import { denseGeometryKit, denseGeometryOnce, type DenseShape } from './denseGeometryMake.ts'
import { denseGeometryPushed } from './denseGeometryNoise.ts'
import { CRACK_PUSH } from './denseGeometryShapes.ts'
import { hardChart, type Station } from './hard.ts'
import type { ChartNode } from './chart.ts'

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
  const [x, y, z] = [0, 0.08, 1].map((c) => c / Math.hypot(0, 0.08, 1)) as [number, number, number]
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
  load: [1, MOST_LOAD, 1],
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
    kit.put(world.scene, ground, kit.paint('#6d7656', 0.95), [0, 0, -2000], [-Math.PI / 2, 0, 0])
    const shapes = denseGeometryOnce<DenseShape>()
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
