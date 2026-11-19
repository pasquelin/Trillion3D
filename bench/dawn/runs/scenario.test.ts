// What a scenario's segment does to the page, frame by frame: a control of the page's panel pressed
// by its name ahead of its frame, a press replayed on the canvas read as a click by the page's own
// kit, the camera turned about the eye; a game's car driven through its city (`chase`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt, createPlayer, readScenario, type Segment } from './scenario.ts'
import { controls } from '../../kit/controls.ts'
import { onClick } from '../../kit/pointer.ts'

/** A fresh registry of the page's panels for one test. */
function freshPanels(t: TestContext) {
  const page = globalThis as { benchControls?: unknown }
  const kept = page.benchControls
  delete page.benchControls
  t.after(() => (page.benchControls = kept))
}

/** An input event of the bench's browser: its fields those it was made with. */
class InputEvent extends Event {
  constructor(type: string, init: Record<string, unknown> = {}) {
    super(type)
    Object.assign(this, init)
  }
}

/** The bench's browser and a world, as the player reaches them; the poses the camera took. */
function page() {
  const canvas = Object.assign(new EventTarget(), { css: { width: 200, height: 100 } })
  const browser = {
    canvases: [canvas],
    InputEvent,
    document: new EventTarget(),
    window: new EventTarget(),
  }
  const looked: number[][] = []
  const set = () => {}
  const world = {
    camera: { position: { set }, lookAt: (...target: number[]) => void looked.push(target) },
    controls: { target: { set } },
  }
  return { canvas, player: createPlayer(browser as never, world as never), looked }
}

/** Plays `segment` whole on `player`, `after(i)` once each frame's input is given. */
function play(
  player: ReturnType<typeof createPlayer>,
  segment: Segment,
  after?: (i: number) => void,
) {
  player.begin(segment)
  for (let i = 0; i < segment.frames; i++) {
    player.step(segment, i)
    after?.(i)
  }
  player.end(segment)
}

test('a control is pressed by its name ahead of its frame, the page’s own code run', (t) => {
  freshPanels(t)
  const log: string[] = []
  controls(
    { forwardRun: () => log.push('forwardRun'), blow: ['bump', 'legSweep'] },
    (values, key) => void (key && log.push(`${key} ${values.blow}`)),
  )
  const segment: Segment = {
    name: 'path',
    frames: 4,
    press: [
      { frame: 2, control: 'blow', value: 'legSweep' },
      { frame: 2, control: 'forwardRun' },
    ],
  }
  play(page().player, segment, (i) => log.push(`frame ${i}`))
  assert.deepEqual(log, ['frame 0', 'frame 1', 'blow legSweep', 'forwardRun', 'frame 2', 'frame 3'])
})

test('a still press replayed on the canvas is a click to the page’s kit', () => {
  const { canvas, player } = page()
  const clicks: number[][] = []
  onClick(canvas as never, (event) => void clicks.push([event.offsetX, event.offsetY]))
  play(player, {
    name: 'click',
    frames: 2,
    events: [
      { frame: 0, type: 'pointerdown', x: 0.5, y: 0.25, buttons: 1 },
      { frame: 1, type: 'pointerup', x: 0.5, y: 0.25 },
    ],
  })
  assert.deepEqual(clicks, [[100, 25]])
})

/** The long district's start: the eye at 1.7 m, looking down the street (−z). */
const HOME: NonNullable<Segment['camera']>['from'] = {
  position: [0, 1.7, 12],
  target: [0, 1.7, -100],
}

/** `a` and `b` within a micrometre, number by number. */
const near = (a: readonly number[], b: readonly number[]) =>
  assert.ok(
    a.every((v, k) => Math.abs(v - b[k]) < 1e-6),
    `${a} is not ${b}`,
  )

test('a turn sweeps the sight about the eye, to the right, back where it began, its height kept', () => {
  const turn = { from: HOME, turns: 1 }
  near(cameraAt(turn, 0).target, HOME.target)
  near(cameraAt(turn, 0.25).target, [112, 1.7, 12])
  near(cameraAt(turn, 0.5).target, [0, 1.7, 124])
  near(cameraAt(turn, 1).target, HOME.target)
  near(cameraAt(turn, 0.5).position, HOME.position)
  near(cameraAt({ from: HOME }, 0.5).target, HOME.target)
})

test('a whole turn over a segment of 121 frames is 3° a frame, from its first frame to its last', () => {
  const { player, looked } = page()
  play(player, { name: 'turn', frames: 121, camera: { from: HOME, turns: 1 } })
  const headings = looked.map(([x, , z]) => Math.atan2(x - 0, 12 - z))
  assert.equal(headings.length, 121)
  for (let i = 1; i < headings.length; i++) {
    const step = ((headings[i] - headings[i - 1] + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
    assert.ok(Math.abs(step - Math.PI / 60) < 1e-9, `frame ${i}: ${step} rad`)
  }
  near(looked.at(-1)!, HOME.target)
})

/** The key a keyboard event names. */
const codeOf = (event: Event) => (event as Event & { code: string }).code

test('the chase presses Play, skips the film, then drives: W held, one steer at a time', () => {
  const document = new EventTarget(),
    locks: boolean[] = []
  const held = new Set<string>(),
    seen: string[] = []
  document.addEventListener('keydown', (event) => {
    held.add(codeOf(event))
    seen.push(codeOf(event))
  })
  document.addEventListener('keyup', (event) => held.delete(codeOf(event)))
  const browser = {
    canvases: [Object.assign(new EventTarget(), { css: { width: 200, height: 100 } })],
    InputEvent,
    document,
    window: new EventTarget(),
    lockPointer: (on: boolean) => void locks.push(on),
  }
  const player = createPlayer(browser as never, {} as never)
  const scenario = readScenario('chase')
  const [lock, skip, ...driven] = scenario.segments
  play(player, lock)
  assert.deepEqual(locks, [true], 'the canvas takes the mouse, as on Play')
  play(player, skip)
  assert.deepEqual(seen, ['Enter'], 'one key skips the film')
  assert.ok(lock.measure === false && skip.measure === false, 'the way in is not measured')
  let steered = 0
  for (const segment of driven)
    play(player, segment, () => {
      const steering = ['KeyA', 'KeyD'].filter((code) => held.has(code))
      assert.ok(steering.length <= 1, 'never both ways at once')
      steered += steering.length
      if (segment.name !== 'brake') assert.ok(held.has('KeyW'), `${segment.name}: W held`)
    })
  assert.equal(held.size, 0, 'every key let go at the end')
  assert.ok(steered > 0, 'the car is steered')
  const seconds = driven.reduce((sum, { frames }) => sum + frames, 0) / 120
  assert.equal(seconds, 20, 'twenty seconds measured')
})
