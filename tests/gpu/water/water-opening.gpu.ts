// The opening of a world on thin water over a bed of instanced pebbles (`waterOpeningPage.ts`): from the first image its canvas
// shows, every image shows the whole bed through the water — never the bed bare, its water's code or programs still on their
// way, nor the water over a bed whose clusters did not fit the cut's list —, whether the water or its bed joins
// the session last, the water's code served as over a network. The bed asks more clusters than the list first holds, so it grew. No
// device error.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { soundPageProof, type PageProofResult } from '../../kit/device/enginePageProof.ts'
import { INITIAL_VISIBLE } from '../../../packages/sdk-browser/src/geometry/dag/visible/layout.ts'
import { OPENINGS, type Opened } from './waterOpeningPage.ts'

interface Result extends PageProofResult {
  opened?: Opened[]
}

test('no image of an opening shows thin water without its bed, nor the bed without its water', async () => {
  const { opened = [] } = (await soundPageProof(
    resolve(import.meta.dirname, 'waterOpeningPage.ts'),
    'waterOpening',
    'run',
  )) as Result
  assert.deepEqual(
    opened.map(({ opening, failed, errors }) => [opening, failed, errors]),
    OPENINGS.map((opening) => [opening, undefined, []]),
  )
  for (const { opening, images, room } of opened) {
    assert.ok(images.length > 0, `${opening}: an image is shown`)
    assert.ok(room > INITIAL_VISIBLE, `${opening}: the bed asks more than the list first holds`)
    images.forEach(({ bare, hollow }, image) =>
      assert.deepEqual({ bare, hollow }, { bare: 0, hollow: 0 }, `${opening}: the image ${image}`),
    )
  }
})
