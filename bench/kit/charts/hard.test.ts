// What the hard charts share (`hard.ts`): the tour a pure function of time that stands at each
// station and glides on, the page's settings told to the chart — the station stood at with the tour
// off, the load laid, the pause standing what moves —, and every hard chart of the index dressed in
// a headless world at its least load and at its most.
import test from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { CHARTS } from './index.ts'
import { freshPanels } from '../controls.fixture.ts'
import { dressed, headlessWorld, STEP_MS } from './charts.fixture.ts'
import { hardControls, hardDressed, tourAt, type Station } from './hard.ts'

/** Three stations: the first stood at 4 s then left on a 2 s glide, the second cut away from, the
 *  third on the shared times. */
const STATIONS: readonly Station[] = [
  { eye: [0, 1, 10], target: [0, 1, 0], stand: 4, glide: 2 },
  { eye: [10, 1, 0], target: [0, 1, 0], fov: 60, stand: 1, glide: 0 },
  { eye: [0, 9, 0.1], target: [0, 0, 0] },
]

// Mutant: the glide's share taken of the whole tour (`left / whole`), red on the middle of a glide.
test('the tour stands at each station, glides to the next, cuts where a glide is none, and loops', () => {
  assert.deepEqual(tourAt(STATIONS, 0), { eye: [0, 1, 10], target: [0, 1, 0], fov: 40 })
  assert.deepEqual(tourAt(STATIONS, 3.999), tourAt(STATIONS, 0), 'stood at till its time ends')
  // Half the glide's time is half its way: the easing is even about its middle.
  assert.deepEqual(tourAt(STATIONS, 5), { eye: [5, 1, 5], target: [0, 1, 0], fov: 50 })
  assert.deepEqual(tourAt(STATIONS, 6).eye, [10, 1, 0], 'the second station')
  assert.deepEqual(tourAt(STATIONS, 7).eye, [0, 9, 0.1], 'a cut: the third at once')
  // The whole tour: 4 + 2, 1 + 0, then the shared 4 + 3.
  assert.deepEqual(tourAt(STATIONS, 14 + 2), tourAt(STATIONS, 2), 'walked again')
  assert.deepEqual(tourAt(STATIONS, 5), tourAt(STATIONS, 5), 'one view at one time')
})

// Mutants: the station read while the tour is on, red on the eye; `movedAt` left standing by a new
// load, red on the paused world a load is laid in.
test('a hard chart’s settings place its camera, lay its load and stand what moves', async (t) => {
  freshPanels(t)
  const world = await headlessWorld(t)
  const laid: number[] = [],
    moved: number[] = [],
    told: (string | undefined)[] = []
  const chart = hardDressed(world, STATIONS, {
    lights: [],
    lay: (load) => laid.push(load),
    animate: (time) => moved.push(time),
    told: (_, key) => told.push(key),
  })
  controls(hardControls(STATIONS.length, [1, 8, 3]), chart.onChange)
  assert.deepEqual(laid, [3], 'the load a page opens at')
  world.render()
  const eye = world.camera.position
  assert.deepEqual([eye.x, eye.y, eye.z], [0, 1, 10], 'the tour starts at the first station')
  pressControl('tour', false)
  pressControl('station', 2)
  world.render()
  assert.deepEqual([eye.x, eye.y, eye.z, world.camera.fov], [10, 1, 0, 60], 'the station chosen')
  pressControl('pause', true)
  world.render()
  const paused = moved.length
  world.render()
  assert.equal(moved.length, paused, 'paused, nothing is moved again')
  pressControl('load', 8)
  world.render()
  assert.deepEqual(laid, [3, 8])
  assert.equal(moved.length, paused + 1, 'what a new load adds is moved once, paused or not')
  assert.deepEqual(
    told,
    [undefined, 'tour', 'station', 'pause', 'load'],
    'the chart hears every setting, its own among them',
  )
})

// Mutants: the tour read at the world's time whatever the speed, red on the eye of the fast tour;
// the tour's time set to the world's times the speed at a change (`walked = time * factor`), red on
// the jump.
test('the tour is walked at the speed chosen, a new speed going on from where it stands', async (t) => {
  freshPanels(t)
  const world = await headlessWorld(t)
  const chart = hardDressed(world, STATIONS, { lights: [], lay: () => {} })
  controls(hardControls(STATIONS.length, [1, 8, 3]), chart.onChange)
  const eye = world.camera.position
  const at = () => [eye.x, eye.y, eye.z]
  /** The eye of the tour `seconds` into it. */
  const tourEye = (seconds: number) => [...tourAt(STATIONS, seconds).eye]
  const near = (seconds: number, what: string) =>
    assert.ok(Math.hypot(...at().map((x, k) => x - tourEye(seconds)[k]!)) < 1e-9, what)
  const step = STEP_MS / 1000
  // The first tick lives no time; three more at the normal speed are three steps of the tour.
  for (let tick = 0; tick < 4; tick++) world.render()
  near(3 * step, 'the normal speed walks the world’s time')
  pressControl('speed', 'veryFast')
  world.render()
  near(
    3 * step + 16 * step,
    'very fast, a step of the world is sixteen of the tour, from where it stood',
  )
  pressControl('speed', 'slow')
  world.render()
  near(3 * step + 16 * step + step / 4, 'slow, a quarter of a step')
})

test('every hard chart dresses a headless world and lays its least load and its most', async (t) => {
  freshPanels(t)
  for (const chart of CHARTS.filter(({ controls: specs }) => specs && 'tour' in specs)) {
    const { world, dressed: chartWorld } = await dressed(t, chart)
    const specs = chart.controls!
    controls(specs, chartWorld.onChange)
    const [least, most] = specs.load as readonly number[]
    for (const load of [least!, most!]) pressControl('load', load)
    pressControl('load', least!)
    for (let tick = 0; tick < 3; tick++) world.render()
    assert.ok(world.scene.children.length > 0, `${chart.id} stands in its world`)
  }
})
