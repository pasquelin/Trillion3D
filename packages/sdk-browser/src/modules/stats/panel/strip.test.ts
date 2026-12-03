// The image strip on a canvas whose pen records its fills: a slot whose read brought no new image
// wears a colour of its own (a hatch), one no read filled stays empty, and so does the first read
// after one (its images may span the slots before); its legend names the hatch, each key's hint its
// title.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { StatsStripImage } from '../../../../../sdk-core/src/modules/stats/report.ts'
import { installDocument } from './dom.fixture.ts'
import { panelWords } from './panelWords.ts'
import { SPARK } from './spark.ts'
import { imageStrip, makeStrip } from './strip.ts'
import { NONE_COLOURS, NONE_SWATCH, VERDICT_COLOURS } from './style.ts'

/** A canvas whose pen records each rectangle it fills: its colour and its first column. */
function recordedCanvas() {
  const fills: [string, number][] = []
  const pen = {
    fillStyle: '',
    strokeStyle: '',
    fillRect(x: number) {
      fills.push([pen.fillStyle, x])
    },
    ...Object.fromEntries(
      [
        'clearRect',
        'save',
        'restore',
        'beginPath',
        'rect',
        'clip',
        'moveTo',
        'lineTo',
        'stroke',
      ].map((name) => [name, () => {}]),
    ),
  }
  const canvas = { width: 0, height: 0, getContext: () => pen }
  return { canvas: canvas as unknown as HTMLCanvasElement, fills }
}

const drawn: StatsStripImage = { verdict: 'drawn', because: 'viewMoved', causes: [] },
  next: StatsStripImage = { ...drawn }

const column = (slot: number) => (slot - 1) * 16

test('a slot whose read brought no new image is hatched; one no read filled stays empty', () => {
  const { canvas, fills } = recordedCanvas()
  const strip = imageStrip(canvas)
  const window = [...Array.from({ length: 99 }, () => ({ ...drawn })), drawn]
  strip.push([drawn])
  strip.push(null)
  strip.push(window)
  strip.push(window)
  strip.push([...window, next])
  strip.draw()
  assert.deepEqual(
    fills,
    [
      [NONE_COLOURS[0], column(SPARK - 2)],
      [VERDICT_COLOURS.drawn, column(SPARK - 1)],
    ],
    'the slot of no read, the first read after it (a window that may span the slots before), and ' +
      'the slots before, left empty',
  )
})

test('a window started again since the last read gives the slot all its images', () => {
  const { canvas, fills } = recordedCanvas()
  const strip = imageStrip(canvas)
  strip.push([drawn])
  strip.push([next])
  strip.draw()
  assert.deepEqual(fills, [[VERDICT_COLOURS.drawn, column(SPARK - 1)]])
})

test("the strip's legend names the hatch of a slot no image reached, each key hinted", (t) => {
  const page = installDocument()
  t.after(page.restore)
  const { keys } = makeStrip(panelWords(undefined), 't3s-strip')
  const entries = [...keys.children] as HTMLElement[]
  const none = entries.find((key) => key.textContent === 'no image')!
  assert.equal((none.children[0] as HTMLElement).style.background, NONE_SWATCH)
  assert.match(none.title, /^A quarter second in which no new image of the main view reached/)
  assert.ok(
    entries.slice(1).every((key) => key.title),
    'every key but the name hinted',
  )
})
