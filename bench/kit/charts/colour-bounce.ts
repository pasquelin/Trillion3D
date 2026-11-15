/**
 * COLOUR BOUNCE (#1598): the light a coloured surface gives back tints a white one near it — the
 * light arriving on the coloured surface, times its colour, times the share of the white one's view
 * it fills. The car's chart holds all three small: a grey wall, the car's face toward it in shade,
 * a tint of 2 %. Here each is made large, honestly: saturated matte paints, faces in full light,
 * receivers near them lit by little else, the engine's defaults, every pass a page's world runs left
 * on as the car's chart leaves them. Four situations (`bounceSituations.ts`), in each a coloured
 * thing that stands still beside one that moves to and fro at the speed chosen, driven from the
 * frame's seconds (`drive.ts`), so the eye weighs the mover's bounce against the still one's in one
 * image: a room lit by one lamp, red and green walls, a blue column sliding across its back; a red
 * and a green panel in the sun before a white wall, the green sliding along it; three lamps over a
 * white floor before a white wall, the green sweeping between the red and the blue; a red car
 * driving along the white wall, a blue one parked by it. Indirect light off, the tints go.
 *
 * The tint each receiver should show, BY A HAND ESTIMATE — a form factor of the coloured surface
 * seen from the receiver, its albedo in its channel, the light arriving on it, against the
 * receiver's own light, first bounce only; the lead measures them in a browser. Light in the
 * engine's units at exposure 1; albedos linear: the reds and the blue 0.69 in their channel, the
 * green 0.53, the whites 0.85.
 * - room, a lamp of 48 cd 2.95 m up, its light fading from its axis (5.6 under it) to none at its
 *   cone's edge, a radian off, so no arc of it shows on a wall: the red wall's lower half takes
 *   about 0.9. The tall block's face toward it, half a metre off, sees it fill ~70 % of its view
 *   and takes no direct light: red 0.69 × 0.9 × 0.7 ≈ 0.43 over ~0.3 of its own, red about two and
 *   a half times its green — a plain red face; the short block's face toward the green wall about
 *   twice green. The floor 0.3 m off the red wall: ~35 % of its view, 0.22 over ~1 direct, +20 %
 *   red. The back wall half a metre over the column's top, where the lamp gives little: the top,
 *   lit ~5, fills ~10 % of its view, blue ≈ 0.35 over ~0.7 of its own, +50 % blue, following the
 *   column.
 * - sunlit panel, the sun of 3 at 55° behind the wall: a panel's face toward the wall takes 1.6 and
 *   fills ~33 % of the wall's view across the 1.5 m gap. Opposite the red panel 0.69 × 1.6 × 0.33 ≈
 *   0.36 over ~0.7 of the wall's own sky and ground light, +50 % red; opposite the green one ≈
 *   0.28, +40 % green; each fading to none within a metre past the panel's end.
 * - lamps, 20 cd 2.6 m up: a pool's middle takes 3.0 in its lamp's colour, ~1.8 over the pool. The
 *   wall 0.6 m up before a pool sees it fill ~27 % of its view: 0.85 × 1.8 × 0.27 ≈ 0.41 in that
 *   colour over ~0.15 of its own from the dim sky, the colour about 2.7 times the others; between
 *   two lamps their glows add.
 * - car, its side a metre off the wall, sunlit at 1.6: its red body and roof fill ~20 % of the
 *   wall's view at the body's height, 0.69 × 1.6 × 0.2 ≈ 0.22 over ~0.7, +30 % red over about the
 *   car's length; the parked blue car's alike in blue.
 *
 * A ghost proof walks each situation (`situate`, `bounceWalks.ts`,
 * `tests/gpu/ghost/colour-bounce.gpu.ts`): its mover from its way's start to its middle at the speed
 * by default, the camera strafed, both; it dresses the room's walk at first, the situation the page
 * shows first. That proof holds no trail; the chart's own, the tint against the reference, is still
 * owed (`proof`, `owed`). The page drives the movers itself, from its first
 * change on (`wayRun`): a proof that never calls it places them.
 */
import { turned, type Chart, type GhostDressed } from './chart.ts'
import {
  driveTo,
  SITUATIONS,
  situationsOf,
  type Situation,
  type SituationName,
} from './bounceSituations.ts'
import { walkIn } from './bounceWalks.ts'
import { wayRun } from './drive.ts'
import { stand } from './ghost.ts'
import { keepOut } from './room.ts'

/** The movers' speed by default, metres a second. */
export const SPEED = 1.2

/** Whether `name` names a situation of the chart. */
const isSituation = (name: string): name is SituationName =>
  (SITUATIONS as readonly string[]).includes(name)

export const colourBounce: Chart<GhostDressed> = {
  id: 'colour-bounce',
  title: 'Colour bounce: coloured light on white surfaces',
  shows:
    'Coloured walls, panels, lamps and cars light the white surfaces near them, one thing still and one moving in each situation. Indirect light off takes the tints away.',
  right:
    'A white surface takes the hue of what faces it, steady by the still thing. By the mover the tint follows it as a rough shape of it, never coming and going, and nothing stays where it was.',
  proof: 'tests/gpu/bounce/colour-bounce.gpu.ts',
  owed: 'the lead of #1598: the tint of each situation’s receiver against the engine’s reference render',
  controls: {
    situation: SITUATIONS,
    speed: [0, 10, SPEED, 0.1],
    pause: false,
    shadows: true,
    indirectLight: true,
    smoothing: true,
  },
  stats: true,
  dress(world, engine) {
    const situations = situationsOf(world, engine)
    const every = new Set(Object.values(situations).flatMap(({ nodes }) => nodes))
    const lights = new Set(Object.values(situations).flatMap(({ lights }) => lights))
    let shown: Situation | null = null
    const drive = wayRun(world, (run) => shown && driveTo(shown, run))
    // The situation chosen: the nodes of the others out of the scene, its own in, the camera set.
    const show = (name: SituationName) => {
      const next = situations[name]
      if (next === shown) return
      shown = next
      for (const node of every) if (!next.nodes.includes(node)) world.scene.remove(node)
      for (const node of next.nodes) if (node.parent !== world.scene) world.scene.add(node)
      world.scene.background = next.background
      const { camera } = world
      camera.fov = next.fov
      camera.position.set(...next.eye)
      camera.lookAt(...next.target)
      camera.updateMatrixWorld(true)
    }
    const onChange: GhostDressed['onChange'] = (values, key) => {
      if (turned(key, 'situation')) show(values.situation as SituationName)
      if (turned(key, 'speed')) drive.speed = Number(values.speed)
      if (turned(key, 'pause')) stand(world, values)
      if (turned(key, 'shadows'))
        for (const light of lights) light.castShadow = values.shadows !== false
      if (turned(key, 'indirectLight')) keepOut(world, { indirect: values.indirectLight === false })
      if (turned(key, 'smoothing')) keepOut(world, { temporal: values.smoothing === false })
      // The page drives the movers from its first change on; a proof that never calls this
      // places them itself.
      drive.start()
    }
    // A situation shown and its walk (`walkIn`), the page's listener beside it.
    const walked = (name: SituationName): GhostDressed => {
      show(name)
      return { ...walkIn(world, situations[name], name, SPEED), onChange, situate }
    }
    const situate = (name: string) => (isSituation(name) ? walked(name) : undefined)
    return walked(SITUATIONS[0])
  },
}
