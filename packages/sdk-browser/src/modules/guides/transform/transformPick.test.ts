// The control picks as any caller picks a guide (`../guidePick.ts`), its own guides alone.
// The handle under the pointer, and within a few pixels of it: a thin shaft is taken a few pixels off, the nearest handle winning.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixtureDrag } from '../../../camera/controls/controls.fixture.ts'
import { near, riggedBox, unit } from './transform.fixture.ts'

/** The x shaft of `rigged` dragged 40 px right from `y`, CSS pixels down the 400 px canvas:
 *  whether it moved the box, the orbit resting. */
function draggedFrom({ surface, camera, box }: ReturnType<typeof riggedBox>, y: number) {
  fixtureDrag(surface, 40, 0, { clientX: 243, clientY: y })
  return near(box.position.x, 40 * unit) && camera.position.x === 0
}

/** `draggedFrom` a control picking `pickTolerance` pixels off its handles. */
const pressedBeside = (y: number, pickTolerance?: number) =>
  draggedFrom(riggedBox({ pickTolerance }), y)

test('a press a few pixels beside a shaft takes it', () => {
  // The x shaft is about 4 px thick each side of its axis, at y = 200.
  assert.equal(pressedBeside(193), true, '3 px off its side: taken')
  assert.equal(pressedBeside(188), false, '8 px off: the orbit turns')
  assert.equal(pressedBeside(193, 0), false, 'no tolerance: under the pointer alone')
  assert.equal(pressedBeside(186, 10), true, 'a tolerance of 10 px reaches 10 px off')
})

test('the control picks its own guides alone: a guide of the page over a shaft leaves it the press', () => {
  const rigged = riggedBox()
  // A line of the page's, in the foreground, across the x shaft halfway to the eye: nearer.
  rigged.guides.lines({ positions: [0.5, -1, 5, 0.5, 1, 5], width: 8, foreground: true })
  assert.ok(draggedFrom(rigged, 200), 'the shaft dragged, the orbit never heard the press')
})

test('a page clearing its guides leaves the control its handles: drawn, and pressed', () => {
  const rigged = riggedBox()
  const { guides } = rigged
  const handles = guides.vertexCount
  guides.lines({ positions: [0, 0, 0, 1, 1, 1] })
  guides.clear()
  assert.equal(guides.vertexCount, handles, 'the page’s line gone, the handles held')
  assert.ok(draggedFrom(rigged, 200), 'the shaft dragged, the orbit never heard the press')
})
