/**
 * What the hard charts share (#1604). A hard chart loads one family of the engine with the cases
 * known to put it in difficulty, all in one world, so that a person sees its defects by eye and a
 * measure reads what the family costs: every pass on at the quality preset's value, as on a page,
 * and no isolation — the family is judged in the whole engine, each pass keeping its switch. Its
 * camera walks a tour of stations, each a view that provokes some of those cases — what leaves the
 * screen, a grazing angle, the far end —, standing at each then gliding to the next, a pure function
 * of the world's time; the tour off, it stands at the station chosen. A family is judged in three
 * cases, for what an image holds and what it costs both change with them: the view still (the tour
 * off), the view moving (the tour at its normal speed), the view moving very fast (the tour's time
 * run sixteen times as fast, `speed`: what leaves the screen, what a history must let go of, what
 * the streaming must bring, all at once). Its `load` multiplies what
 * the family has to do, from the least to more than a frame holds. What moves in it moves on the
 * world's clock: the pause stands it, the freeze its drawing too (`stand`). Its proof, a budget of
 * each pass's work against what the image shows as the cube's is, is owed till the charts are
 * accepted by eye.
 */
import { clamp, lerp, saturate, smoothstep } from '../../../packages/math/src/scalar/reals.ts'
import type { ControlSpec, Value } from '../controls.ts'
import {
  turned,
  type Chart,
  type ChartEngine,
  type ChartWorld,
  type Dressed,
  type Vec3,
} from './chart.ts'
import { SPEEDS, stand, type Speed } from './ghost.ts'
import { switchPasses } from './room.ts'

/** A view of the tour: where the eye stands and what it looks at, its vertical field in degrees
 *  (`FOV` where left out), the seconds the tour stands there (`STAND_SECONDS`) and the seconds it
 *  takes to glide on to the next (`GLIDE_SECONDS`; none is a cut, the camera there at once). */
export interface Station {
  readonly eye: Vec3
  readonly target: Vec3
  readonly fov?: number
  readonly stand?: number
  readonly glide?: number
}

const FOV = 40
/** The seconds the tour stands at a station, and glides on to the next, where it names none. */
export const STAND_SECONDS = 4
export const GLIDE_SECONDS = 3

/** The view a camera takes: an eye, an aim, a field. */
type View = Required<Pick<Station, 'eye' | 'target' | 'fov'>>

const viewOf = ({ eye, target, fov = FOV }: Station): View => ({ eye, target, fov })

const between = (a: Vec3, b: Vec3, u: number): Vec3 => [
  lerp(a[0], b[0], u),
  lerp(a[1], b[1], u),
  lerp(a[2], b[2], u),
]

/** The view of the tour of `stations` at `time` seconds, a pure function of it: each station stood
 *  at, then left for the next on an eased glide of the eye, the aim and the field, the last gliding
 *  back to the first; the tour then walked again. */
export function tourAt(stations: readonly Station[], time: number): View {
  const spans = stations.map(({ stand: stood = STAND_SECONDS, glide = GLIDE_SECONDS }) => ({
    stood,
    glide,
  }))
  const whole = spans.reduce((sum, { stood, glide }) => sum + stood + glide, 0)
  let left = whole > 0 ? ((time % whole) + whole) % whole : 0
  for (const [k, { stood, glide }] of spans.entries()) {
    const here = viewOf(stations[k]!)
    if (left < stood || whole === 0) return here
    left -= stood
    if (left < glide) {
      const next = viewOf(stations[(k + 1) % stations.length]!)
      const u = smoothstep(saturate(left / glide))
      return {
        eye: between(here.eye, next.eye, u),
        target: between(here.target, next.target, u),
        fov: lerp(here.fov, next.fov, u),
      }
    }
    left -= glide
  }
  return viewOf(stations[0]!)
}

/** The least load, the most, the load a page opens at. */
export type LoadRange = readonly [least: number, most: number, start: number]

/** The speeds the tour is walked at (`SPEEDS`, the ghost charts' own), the normal one first: the
 *  one a page opens at. */
const TOUR_SPEEDS = ['normal', 'slow', 'fast', 'veryFast'] as const satisfies readonly Speed[]

/** The settings of a hard chart of `stations` stations and a load of `load`: the tour, the speed it
 *  is walked at and the station stood at with it off, the load, the pause and the freeze, and a
 *  switch for each pass the room's table names (`switchPasses`), all on. */
export function hardControls(stations: number, [least, most, start]: LoadRange) {
  return {
    tour: true,
    speed: TOUR_SPEEDS,
    station: [1, stations, 1, 1],
    load: [least, most, start, 1],
    pause: false,
    freeze: false,
    shadows: true,
    indirectLight: true,
    occlusion: true,
    reflections: true,
    smoothing: true,
  } as const satisfies Record<string, ControlSpec>
}

/** What a hard chart builds: the lights whose shadows the `shadows` switch turns; how its world is
 *  laid for a load, told at the start and at each change of it; what moves in it, written for the
 *  world's `time` in seconds ahead of each frame whose time changed — none on a paused clock; and
 *  the listener of the settings of its own (`Hard.settings`), told as `Dressed.onChange` is. */
export interface Built {
  readonly lights: readonly { castShadow: boolean }[]
  lay(load: number): void
  animate?(time: number): void
  told?(values: Readonly<Record<string, Value>>, key?: string): void
}

/** The page's side of a hard chart's settings (`hardControls`), told as `Dressed.onChange`: the
 *  camera placed ahead of each frame on the tour, or at the station chosen; the world laid for the
 *  load; the clock and the drawing stood (`stand`); each pass switched (`switchPasses`). The tour
 *  is walked on a time of its own, the world's run at the speed chosen: one speed from the start
 *  is a pure function of the world's time, and a new speed goes on from where the tour stands,
 *  with no jump. The frame hook is added at the first call. */
export function hardDressed(
  world: ChartWorld,
  stations: readonly Station[],
  { lights, lay, animate, told }: Built,
): Dressed {
  let touring = true,
    stood = 0,
    hooked = false,
    movedAt = NaN,
    factor: number = SPEEDS.normal,
    walked = 0,
    walkedAt = NaN
  const { camera } = world
  const place = ({ eye, target, fov }: View) => {
    camera.fov = fov
    camera.position.set(...eye)
    camera.lookAt(...target)
    camera.updateMatrixWorld(true)
  }
  return {
    onChange(values, key) {
      if (turned(key, 'tour')) touring = values.tour !== false
      if (turned(key, 'speed')) factor = SPEEDS[values.speed as Speed] ?? SPEEDS.normal
      if (turned(key, 'station'))
        stood = clamp(Math.round(Number(values.station)) - 1, 0, stations.length - 1)
      if (turned(key, 'load')) {
        lay(Number(values.load))
        // What the new load adds moves with the rest at the next frame, a paused clock's too.
        movedAt = NaN
      }
      if (turned(key, 'pause', 'freeze')) stand(world, values)
      switchPasses(world, lights, values, key)
      told?.(values, key)
      if (hooked) return
      hooked = true
      world.beforeFrame(({ time }) => {
        if (!Number.isNaN(walkedAt)) walked += (time - walkedAt) * factor
        walkedAt = time
        place(touring ? tourAt(stations, walked) : viewOf(stations[stood]!))
        if (time === movedAt) return
        movedAt = time
        animate?.(time)
      })
    },
  }
}

/** What tells one hard chart from another: its words, its stations, its load, the settings of its
 *  own beside the shared ones — a view of the engine at work, a threshold of its family —, and what
 *  it builds in a world with the families handed (`Built`). */
interface Hard extends Pick<Chart, 'id' | 'title' | 'shows' | 'right'> {
  readonly stations: readonly Station[]
  readonly load: LoadRange
  readonly settings?: Readonly<Record<string, ControlSpec>>
  build(world: ChartWorld, engine: ChartEngine): Built
}

/** The hard chart of `hard`: its settings (`hardControls`), the stats panel open with the page, its
 *  budget proof named and owed (`tests/gpu/cost/<id>-budget.gpu.ts`). */
export function hardChart({ stations, load, settings, build, ...words }: Hard): Chart {
  return {
    ...words,
    proof: `tests/gpu/cost/${words.id}-budget.gpu.ts`,
    owed: 'the lot of #1604: the budget of each pass arrives once the chart is accepted by eye',
    controls: { ...hardControls(stations.length, load), ...settings },
    stats: true,
    dress: (world, engine) => hardDressed(world, stations, build(world, engine)),
  }
}
