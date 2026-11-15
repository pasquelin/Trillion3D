// What the play reads of a page before it opens it (`pageFacts.ts`): its controls' labels as the
// site's kit makes them, the drag of a full turn of its camera, and that drag cut in strokes that
// each stay on the canvas.
import test from 'node:test'
import assert from 'node:assert/strict'
import { controlLabel, EDGE_PX, pageCamera, turnStrokes } from './pageFacts.ts'

const WORDS = {
  'long-district': { controls: { forwardRun: 'Run ahead', lamp: 'Lantern' } },
  'ragdoll-wall-slide': { controls: { push: 'Shove (Space)' } },
}

test("a control's label is the example's word for its key, else the key humanised", () => {
  assert.equal(controlLabel(WORDS, 'long-district', 'forwardRun'), 'Run ahead')
  assert.equal(controlLabel(WORDS, 'ragdoll-wall-slide', 'push'), 'Shove (Space)')
  assert.equal(controlLabel(WORDS, 'long-district', 'highOrbit'), 'High orbit')
  assert.equal(controlLabel(WORDS, 'other-page', 'push'), 'Push', "another page's words unread")
  assert.equal(controlLabel({}, 'long-district', 'pixelError'), 'Pixel error')
})

test("a numbered control reads its stem's word and its number", () => {
  assert.equal(controlLabel(WORDS, 'long-district', 'lamp2'), 'Lantern 2')
  assert.equal(controlLabel(WORDS, 'long-district', 'light3'), 'Light3', 'no word: humanised')
})

test('a full turn drags a canvas height on an orbit, two on a head, none known else', () => {
  const page = (options: string) => `const world = createWorld('view', { ${options} });`
  assert.deepEqual(pageCamera(page("controls: 'orbit', physics: true")), {
    control: 'orbit',
    heights: 1,
  })
  assert.deepEqual(pageCamera(page("controls: 'firstPerson'")), {
    control: 'firstPerson',
    heights: 2,
  })
  assert.deepEqual(pageCamera(page("controls: 'fly'")), { control: 'fly', heights: null })
  assert.deepEqual(pageCamera(page('physics: true')), { control: null, heights: null })
})

/** The boss's canvas: 1566 CSS px wide from the page's left edge. */
const VIEW = { x: 0, width: 1566 }

/** Whether every stroke of `strokes` starts and ends on the view, keeping its edges. */
const onView = (strokes: ReturnType<typeof turnStrokes>) =>
  strokes.every(({ from, to }) => from <= VIEW.width - EDGE_PX && to >= EDGE_PX)

test("an orbit's turn is one stroke across the canvas in a refresh's moves", () => {
  const strokes = turnStrokes(1054, VIEW)
  assert.deepEqual(strokes, [{ from: 1558, to: 504, moves: 120 }])
  assert.ok(onView(strokes))
})

test("a head's turn, longer than the canvas is wide, is cut in strokes that stay on it", () => {
  const strokes = turnStrokes(2108, VIEW)
  assert.equal(strokes.length, 2)
  assert.ok(onView(strokes))
  assert.equal(
    strokes.reduce((sum, { from, to }) => sum + from - to, 0),
    2108,
    'the whole turn',
  )
  assert.equal(
    strokes.reduce((sum, { moves }) => sum + moves, 0),
    120,
  )
  const edge = turnStrokes(1560, VIEW)
  assert.equal(edge.length, 2, 'a stroke keeps clear of both edges')
  assert.ok(onView(edge))
})
