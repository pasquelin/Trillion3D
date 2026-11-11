// How a joined source's row draws in the image that follows, told in one walk of its pages
// (`webgpuSourcePages`, `webgpuSourceResident`): resident with every page in its slot with its
// bytes; given up once every page it misses was given up for good — none of them ever lands, a
// wait for it ends —; else missing. The pages missing are asked below every view's requests, one
// ask at a time: while the last is still to be read, a page that may land answers at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PlacementRows } from '../rows/rows.ts'
import { webgpuSourcePages, webgpuSourceResident } from './webgpuAppend.ts'

/** Where the root's pages start in the catalogue. */
const BASE = 10

/** A page of the root: in its slot with its bytes, or not; given up for good, or not. */
type Page = { resident?: boolean; refused?: boolean }

/** A runtime whose one root reads row 0 of `rows`, its pages `pages`: `asks` hears each ask for
 *  the missing ones, its last one still to be read while `pending.left`. */
function runtime(pages: Page[]) {
  const rows = {} as PlacementRows
  const records = pages.map(({ resident }) => (resident ? { geometryPage: {} } : {}))
  const root = { placement: { rows, index: 0 }, packedBase: BASE, pages: records }
  const asks: number[][] = [],
    pending = { left: 0 }
  const rt = {
    layout: {
      selectionRoots: [root],
      clusters: { offsetOf: (page: number) => (pages[page - BASE]?.resident ? page : -1) },
    },
    gpu: { device: {}, cache: {} },
    run: { lost: false },
    services: {
      residency: {
        refused: (record: object) => !!pages[records.indexOf(record)]?.refused,
        prefetch: (missing: number[]) => (asks.push([...missing]), pending),
      },
    },
  } as unknown as WebgpuPagesRuntime
  return { rt, rows, asks, pending }
}

test('a row with every page resident is resident, nothing asked', () => {
  const { rt, rows, asks } = runtime([{ resident: true }, { resident: true }])
  assert.equal(webgpuSourcePages(rt, rows, 0), 'resident')
  assert.equal(webgpuSourceResident(rt, rows, 0), true)
  assert.deepEqual(asks, [])
})

test('a row missing a page that may land is missing, its missing pages asked once at a time', () => {
  const { rt, rows, asks, pending } = runtime([{ resident: true }, { refused: true }, {}])
  assert.equal(webgpuSourcePages(rt, rows, 0), 'missing')
  assert.deepEqual(asks, [[BASE + 1, BASE + 2]], 'both asked, the one given up among them')
  pending.left = 1
  assert.equal(webgpuSourcePages(rt, rows, 0), 'missing', 'answered while the ask is read')
  assert.equal(webgpuSourceResident(rt, rows, 0), false)
  assert.equal(asks.length, 1, 'no second ask meanwhile')
})

test('a row whose every missing page was given up for good is given up, and never resident', () => {
  const { rt, rows, asks, pending } = runtime([{ resident: true }, { refused: true }])
  assert.equal(webgpuSourcePages(rt, rows, 0), 'given-up')
  pending.left = 1
  assert.equal(webgpuSourceResident(rt, rows, 0), false, 'a resident row is one whole')
  assert.equal(webgpuSourcePages(rt, rows, 0), 'given-up', 'told while its ask is read too')
  assert.deepEqual(asks, [[BASE + 1]], 'asked as any missing page, once')
})
