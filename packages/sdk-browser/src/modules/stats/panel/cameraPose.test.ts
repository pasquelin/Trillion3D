// The pose of the camera the image is seen through, on the panel's summary — its position in
// metres, its rotation in radians — and whole in what the panel saves: the instruments' report its
// download writes, and the report a snap carries; paused, the pose the display froze on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { statsWord } from '../../../../../sdk-core/src/modules/stats/words.ts'
import { mounted, shownLines } from './mounted.fixture.ts'

/** A camera as a page holds one: its position and its rotation, read where the page set them. */
const cameraAt = (position: number[], rotation: number[], order = 'XYZ') => ({
  position: { x: position[0], y: position[1], z: position[2] },
  rotation: { x: rotation[0], y: rotation[1], z: rotation[2], order },
})

/** The summary line labelled `label`: its label and value. */
const lineOf = (panel: ReturnType<typeof mounted>, label: string) =>
  shownLines(panel.byClass('t3s-line', panel.byClass('t3s-sum')[0])).find(
    ([name]) => name === label,
  )

test('the camera and its rotation have their words', () => {
  assert.equal(statsWord('summary.camera').label, 'Camera')
  assert.equal(statsWord('summary.rotation').label, 'Rotation')
  assert.ok(statsWord('summary.camera').hint && statsWord('summary.rotation').hint)
})

test("the summary shows the camera's pose, the saved reports carry it whole; paused, it stays", (t) => {
  const panel = mounted(t, false)
  const camera = cameraAt([1.234, 4.5, -7], [0.1, -Math.PI / 2, 0])
  Object.assign(panel.world, { camera })
  panel.frame(false)
  panel.tick(1000)
  assert.deepEqual(lineOf(panel, 'Camera'), ['Camera', '1.23 4.50 -7.00'])
  assert.deepEqual(lineOf(panel, 'Rotation'), ['Rotation', '0.100 -1.571 0.000'])
  const whole = { position: [1.234, 4.5, -7], rotation: [0.1, -Math.PI / 2, 0], order: 'XYZ' }
  assert.deepEqual(panel.instruments!.report.camera, whole, 'the download: every digit')
  // A snap carries the report the panel shows (`StatsInstruments.snap`'s `report`).
  const button = (name: RegExp) =>
    panel
      .byClass('t3s-ctl')
      .find((one) => name.test(one.textContent))!
      .dispatch('click')
  button(/Pause/)
  camera.position.x = 9
  camera.rotation.order = 'YXZ'
  panel.frame(false)
  panel.tick(1000)
  assert.deepEqual(lineOf(panel, 'Camera'), ['Camera', '1.23 4.50 -7.00'], 'paused: the pose shown')
  assert.deepEqual(panel.instruments!.report.camera, whole, 'and the one saved')
  button(/Resume/)
  panel.tick(1000)
  assert.deepEqual(lineOf(panel, 'Camera'), ['Camera', '9.00 4.50 -7.00'])
  assert.deepEqual(
    lineOf(panel, 'Rotation'),
    ['Rotation', '0.100 -1.571 0.000 YXZ'],
    'an order other than XYZ said beside',
  )
  panel.stop()
})

test('a world with no camera says none: a dim dash, `null` saved', (t) => {
  const panel = mounted(t, false)
  panel.tick(1000)
  assert.deepEqual(lineOf(panel, 'Camera'), ['Camera', '—'])
  assert.equal(panel.instruments!.report.camera, null)
  panel.stop()
})
