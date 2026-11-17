// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { legendOf } from './visualizeView.ts'

// The shadow maps' views write their legend into one record (`legendOf`): the title made again only
// where the view or the light it shows moved, the entries one of the lists made once — where each
// image split, mapped and joined the title, spread the cached-page entries and made the record.

test('the legend of a view is one record written again at each image, allocating nothing while the view stands', () => {
  const view = 'paged-shadow-map-cached-page'
  const legend = legendOf(view, true, false, 'sun')
  assert.equal(legend.title, 'Cached Page (sun)')
  assert.deepEqual(
    legend.entries.map(([label]) => label),
    ['Cached', 'All Invalidated', 'Dynamic Invalidated', 'Force cached'],
  )
  let other = 0
  const bytes = grown(() => {
    if (legendOf(view, true, false, 'sun') !== legend) other++
  }, [legendOf])
  assert.equal(other, 0, 'the same record at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  assert.equal(
    legendOf(view, false, true, undefined).title,
    'Cached Page',
    'the light no longer shown',
  )
  assert.deepEqual(
    legendOf('paged-shadow-map-shadow-factor', false, false, undefined).entries.map(
      ([label]) => label,
    ),
    ['Lit', 'Shadow'],
  )
})
