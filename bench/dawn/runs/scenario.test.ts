// What a scenario's segment does to the page, frame by frame: a control of the page's panel pressed
// by its name ahead of its frame, a press replayed on the canvas read as a click by the page's own
// kit, the camera turned about the eye.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createPlayer, type Segment } from './scenario.ts'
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
