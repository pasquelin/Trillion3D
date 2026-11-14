// The cards the integration's runners keep name page ranks (`planArrivalHere`): once a compaction
// renumbered them, every card is let go (`forgetPageIntegrationCards`) and each address is sent
// its card again at its next arrival.
import test from 'node:test'
import assert from 'node:assert/strict'
import { forgetPageIntegrationCards, planArrivalHere, releasePageIntegration } from './host.ts'

test('the cards forgotten, an address is planned only once sent its card again', () => {
  try {
    const url = 'host:forgotten',
      specs = Int32Array.from([0, 1, 7])
    assert.equal(planArrivalHere(url, 3, specs)?.count, 1, 'planned, its card kept')
    assert.equal(planArrivalHere(url, 3, undefined)?.count, 1, 'planned from the card kept')
    forgetPageIntegrationCards()
    assert.equal(planArrivalHere(url, 3, undefined), undefined, 'no card kept: none planned')
    assert.equal(planArrivalHere(url, 3, specs)?.count, 1, 'its card sent again: planned')
  } finally {
    releasePageIntegration()
  }
})
