/**
 * THE COLOUR BOUNCE'S CHARTS (#1598): the light a coloured surface gives back tints a white one
 * near it — the light arriving on the coloured surface, times its colour, times the share of the
 * white one's view it fills. The car's chart holds all three small: a grey wall, the car's face
 * toward it in shade, a tint of 2 %. Here each is made large, honestly: saturated matte paints,
 * faces in full light, receivers near them lit by little else, the engine's defaults, every pass a
 * page's world runs left on as the car's chart leaves them. Four charts, a situation each
 * (`bounceSituations.ts`), in each a coloured thing that stands still beside one that moves to and
 * fro at the speed chosen, driven from the frame's seconds (`drive.ts`), so the eye weighs the
 * mover's bounce against the still one's in one image: a room lit by one lamp, red and green walls,
 * a blue column sliding across its back (`colour-bounce-room.ts`); a red and a green panel in the
 * sun before a white wall, the green sliding along it (`colour-bounce-sunlit-panel.ts`); three
 * lamps over a white floor before a white wall, the green sweeping between the red and the blue
 * (`colour-bounce-lamps.ts`); a red car driving along the white wall, a blue one parked by it
 * (`colour-bounce-car.ts`). Indirect light off, the tints go.
 *
 * Each chart's header gives the tint each of its receivers should show, BY A HAND ESTIMATE — a form
 * factor of the coloured surface seen from the receiver, its albedo in its channel, the light
 * arriving on it, against the receiver's own light, first bounce only; the lead measures them in a
 * browser. Light in the engine's units at exposure 1; albedos linear: the reds and the blue 0.69 in
 * their channel, the green 0.53, the whites 0.85.
 *
 * A ghost proof walks each chart (`bounceWalks.ts`, `tests/gpu/ghost/bounceProof.ts`): its mover
 * from its way's start to its middle at the speed by default, the camera strafed, both. That proof
 * holds no trail; each chart's own, the tint against the reference, is still owed (`proof`,
 * `owed`). The page drives the mover itself, from its first change on (`wayRun`): a proof that
 * never calls it places it.
 */
import {
  turned,
  type Chart,
  type ChartEngine,
  type ChartWorld,
  type GhostDressed,
} from './chart.ts'
import { driveTo, type Situation } from './bounceSituations.ts'
import { walkIn, type Walked } from './bounceWalks.ts'
import { wayRun } from './drive.ts'
import { stand } from './ghost.ts'
import { keepOut } from './room.ts'

/** The movers' speed by default, metres a second. */
export const SPEED = 1.2

/** What tells one colour bounce's chart from another: its words, the lot that owes its proof while
 *  it is not on disk, its situation made in the chart's world, and its walk. */
interface Bounce {
  id: string
  title: string
  shows: string
  right: string
  owed?: string
  situation(world: ChartWorld, engine: ChartEngine): Situation
  walk: Walked
}

/** The colour bounce's chart of `situation`, walked by `walk`: its proof the tint of its receivers
 *  against the engine's reference render; its panel the mover's speed, the pause, and the switches
 *  of the shadows, the indirect light and the smoothing. */
export function bounceChart({ situation, walk, ...words }: Bounce): Chart<GhostDressed> {
  return {
    ...words,
    proof: `tests/gpu/bounce/${words.id}.gpu.ts`,
    controls: {
      speed: [0, 10, SPEED, 0.1],
      pause: false,
      shadows: true,
      indirectLight: true,
      smoothing: true,
    },
    stats: true,
    dress(world, engine) {
      const shown = situation(world, engine)
      const drive = wayRun(world, (run) => driveTo(shown, run))
      const onChange: GhostDressed['onChange'] = (values, key) => {
        if (turned(key, 'speed')) drive.speed = Number(values.speed)
        if (turned(key, 'pause')) stand(world, values)
        if (turned(key, 'shadows'))
          for (const light of shown.lights) light.castShadow = values.shadows !== false
        if (turned(key, 'indirectLight'))
          keepOut(world, { indirect: values.indirectLight === false })
        if (turned(key, 'smoothing')) keepOut(world, { temporal: values.smoothing === false })
        // The page drives the mover from its first change on; a proof that never calls this
        // places it itself.
        drive.start()
      }
      return { ...walkIn(world, shown, walk, SPEED), onChange }
    },
  }
}
