// A bench scenario: the same situation on every run, frame for frame — keys held, drags, the
// measurer's orbit, wheel turns, camera poses, or the events a person played recorded frame by
// frame (`../recorder.js`) — in named segments, each measured and optionally captured on its own.
import { lerp } from '../../../packages/math/src/scalar/reals.ts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { WORLD_SCENARIO } from './worldScenario.ts'
import { CUTS_SCENARIO } from './cutsScenario.ts'
import { CHASE_SCENARIO } from './chaseScenario.ts'
import {
  pageClipAction,
  parityScenario,
  poseParity,
  type ClipAction,
  type ParityTrack,
} from './parityScenario.ts'
import type { BenchBrowser } from '../page/dom.ts'
import { pressControl, type Value } from '../../kit/controls.ts'
import type { ShotPlan } from './shots.ts'
import { TAU } from '../../../packages/math/src/constants.ts'
import { readJson } from '../../../scripts/git/repository-files.ts'

/** A point on the canvas as shares of its width and height, so a scenario plays at any size. */
type At = [x: number, y: number]
/** A camera pose: where it stands and what it looks at, world metres. */
type Pose = { position: [number, number, number]; target: [number, number, number] }
/** One input event a recording holds, `frame` counted from its segment's start. */
export type RecordedEvent = {
  frame: number
  type: 'keydown' | 'keyup' | 'pointerdown' | 'pointermove' | 'pointerup' | 'wheel'
  code?: string
  key?: string
  x?: number
  y?: number
  buttons?: number
  button?: number
  deltaY?: number
}
/** A control of the page's panel pressed by its name ahead of frame `frame` of a segment, as a
 *  person presses it (`pressControl`, `bench/kit/controls.ts`): a button alone, a setting with the
 *  `value` it takes. The page's own code runs, under the bench's clock. */
type Press = { frame: number; control: string; value?: Value }
/** A segment: `frames` frames of one situation. `measure: false` plays it unmeasured (a way in). */
export type Segment = {
  name: string
  frames: number
  measure?: boolean
  capture?: boolean
  hold?: string[]
  orbit?: { swing?: number; cycle?: number }
  drag?: { from: At; to: At }
  wheel?: { deltaY: number; every?: number }
  /** The camera moved in a line from `from` to `to` over the segment, its sight turned `turns`
   *  whole turns about the vertical through the eye (`cameraAt`). */
  camera?: { from: Pose; to?: Pose; turns?: number }
  events?: RecordedEvent[]
  /** The page's controls pressed by their names, each ahead of its frame. */
  press?: Press[]
  /** The world's clock stands through the segment: the camera, the clip, the physics and a page's
   *  replay held (`bench/kit/headless.ts`), the view still. A ghost run captures each of its frames
   *  and holds them to one another, never to a reference (`shots.ts`). */
  stand?: boolean
  /** The frames a ghost run captures along the segment (`shots.ts`); any other run captures its
   *  last frame. */
  shots?: ShotPlan
  /** Settings the world takes as the segment begins, each by the name of its public accessor (`world.shadows = …`); `null` inside one gives that setting back to the preset. */
  world?: Record<string, unknown>
  /** A path of the parity file: the camera and the clip's time of each image, posed from its rows (`parityScenario.ts`). */
  track?: ParityTrack
  /** As the segment begins, the page's canvas takes the mouse (`true`), as a browser grants it
   *  when a game's Play asks it, or lets it go (`false`) (`BenchBrowser.lockPointer`). */
  lock?: boolean
}
export type Scenario = {
  name: string
  page?: string
  warm?: number
  /** The display the scenario is meant for, unless the run names one. */
  display?: { width: number; height: number; ratio: number }
  segments: Segment[]
}

/** The measurer's gesture of Chrome (`__m`): a drag swinging ±150 px, two swings per 8 s. */
const ORBIT = { swing: 150, cycle: 960 }

/** Scenarios any page plays: the orbit, a still image, the car driven by keys; and a game's: its
 *  Play, its film skipped, its car driven through its city (`chase`). */
const SCENARIOS: Record<string, Scenario> = {
  orbit: {
    name: 'orbit',
    segments: [
      { name: 'orbit', frames: 480, orbit: ORBIT, capture: true },
      { name: 'still', frames: 240, capture: true },
    ],
  },
  world: WORLD_SCENARIO,
  cuts: CUTS_SCENARIO,
  chase: CHASE_SCENARIO,
  still: { name: 'still', segments: [{ name: 'still', frames: 360, capture: true }] },
  drive: {
    name: 'drive',
    segments: [
      { name: 'straight', frames: 360, hold: ['KeyW'], capture: true },
      { name: 'turn left', frames: 240, hold: ['KeyW', 'KeyA'], capture: true },
      { name: 'brake', frames: 180, hold: ['KeyS'] },
      { name: 'still', frames: 240, capture: true },
    ],
  },
}

/** The scenario `name` means: a built-in one, or a JSON file. */
export function readScenario(name: string): Scenario {
  if (SCENARIOS[name]) return SCENARIOS[name]
  if (name.startsWith('parity:')) return parityScenario(name.slice('parity:'.length))
  const scenario = readJson(name) as Scenario
  if (!Array.isArray(scenario.segments) || !scenario.segments.every((s) => s.frames > 0))
    throw new Error(`BENCH_SCENARIO: ${name} names no segments of frames`)
  return scenario
}

/**
 * The camera of a `camera` segment at `t` of it, 0 its first frame and 1 its last: the eye and the
 * point it looks at each moved in a line from `from` to `to`, then that point turned `turns` whole
 * turns about the vertical through the eye — to the right seen from above for a positive count, as
 * a page's sight turns from −z towards +x —, its height kept. A whole turn over a segment of
 * `n + 1` frames turns the sight `360° / n` a frame.
 */
export function cameraAt(
  { from, to = from, turns = 0 }: NonNullable<Segment['camera']>,
  t: number,
): Pose {
  const position = from.position.map((v, k) => lerp(v, to.position[k], t)) as Pose['position']
  const target = from.target.map((v, k) => lerp(v, to.target[k], t)) as Pose['target']
  if (!turns) return { position, target }
  const angle = TAU * turns * t
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  const [dx, dz] = [target[0] - position[0], target[2] - position[2]]
  return {
    position,
    target: [position[0] + dx * cos - dz * sin, target[1], position[2] + dx * sin + dz * cos],
  }
}

/** Whether `name` is a setting the world takes: an accessor with a setter, on the world or up its prototype chain
 *  but not past it (`Object.prototype` has the setter of `__proto__`, which is no setting). */
export function hasSetter(world: object, name: string) {
  for (let at: object | null = world; at && at !== Object.prototype; at = Object.getPrototypeOf(at))
    if (Object.hasOwn(at, name)) return Boolean(Object.getOwnPropertyDescriptor(at, name)?.set)
  return false
}

/** Writes the settings a segment names into the world, each through its public accessor: a name that has no setter is a named failure. */
export function applyWorldSettings(world: object, segment: Pick<Segment, 'world'>) {
  for (const [name, value] of Object.entries(segment.world ?? {})) {
    if (!hasSetter(world, name))
      throw new Error(`BENCH_SCENARIO: the world has no setting ${name} to write`)
    ;(world as Record<string, unknown>)[name] = value
  }
}

/** Plays segments on the page: `begin`, then `step(i)` before each of its frames, then `end`. */
export function createPlayer(browser: BenchBrowser, world: World) {
  const canvas = browser.canvases[0]
  const { width, height } = canvas.css
  // The canvas fills the page from its corner: a point on it is as far from the page's corner
  // (`client`) as from the canvas's (`offset`, what a click reads, `bench/kit/pointer.ts`).
  const pointer = (type: string, [x, y]: At, buttons: number) =>
    canvas.dispatchEvent(
      new browser.InputEvent(type, {
        pointerId: 7,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: x * width,
        clientY: y * height,
        offsetX: x * width,
        offsetY: y * height,
        buttons,
        button: 0,
      }),
    )
  // A key goes to the document and on to the window, as a browser's does.
  const key = (type: string, code: string, name = code.replace(/^Key/, '').toLowerCase()) => {
    const init = { code, key: name }
    browser.document.dispatchEvent(new browser.InputEvent(type, init))
    browser.window.dispatchEvent(new browser.InputEvent(type, init))
  }
  const orbitAt = (segment: Segment, i: number): At => {
    const { swing, cycle } = { ...ORBIT, ...segment.orbit }
    return [0.5 + (Math.sin((i / cycle) * TAU * 2) * swing) / width, 0.6]
  }
  const pose = ({ position, target }: Pose) => {
    world.camera.position.set(...position)
    world.camera.lookAt(...target)
    // An orbiting page turns round its controls' target: it follows the pose.
    world.controls?.target.set(...target)
  }
  const replay = (event: RecordedEvent) => {
    if (event.type === 'keydown' || event.type === 'keyup') key(event.type, event.code!, event.key)
    else if (event.type === 'wheel')
      canvas.dispatchEvent(
        new browser.InputEvent('wheel', {
          deltaY: event.deltaY,
          clientX: (event.x ?? 0.5) * width,
          clientY: (event.y ?? 0.5) * height,
        }),
      )
    else pointer(event.type, [event.x ?? 0.5, event.y ?? 0.5], event.buttons ?? 0)
  }
  // The page's clip, found when a parity path first needs it.
  let clip: ClipAction | undefined
  const clipAction = () => (clip ??= pageClipAction())
  return {
    begin(segment: Segment) {
      if (segment.lock !== undefined) browser.lockPointer(segment.lock)
      applyWorldSettings(world, segment)
      if (segment.track) {
        world.camera.near = segment.track.near
        world.camera.far = segment.track.far
      }
      for (const code of segment.hold ?? []) key('keydown', code)
      if (segment.orbit) pointer('pointerdown', orbitAt(segment, 0), 1)
      if (segment.drag) pointer('pointerdown', segment.drag.from, 1)
    },
    step(segment: Segment, i: number) {
      const t = segment.frames > 1 ? i / (segment.frames - 1) : 1
      if (segment.orbit) pointer('pointermove', orbitAt(segment, i), 1)
      if (segment.drag) {
        const { from, to } = segment.drag
        pointer('pointermove', [lerp(from[0], to[0], t), lerp(from[1], to[1], t)], 1)
      }
      if (segment.wheel && i % (segment.wheel.every ?? 4) === 0)
        replay({ frame: i, type: 'wheel', deltaY: segment.wheel.deltaY })
      if (segment.track) poseParity(world, clipAction(), segment.track, i)
      if (segment.camera) pose(cameraAt(segment.camera, t))
      for (const event of segment.events ?? []) if (event.frame === i) replay(event)
      for (const { frame, control, value } of segment.press ?? [])
        if (frame === i) pressControl(control, value)
    },
    end(segment: Segment) {
      for (const code of segment.hold ?? []) key('keyup', code)
      if (segment.orbit) pointer('pointerup', orbitAt(segment, segment.frames - 1), 0)
      if (segment.drag) pointer('pointerup', segment.drag.to, 0)
    },
  }
}
