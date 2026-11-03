// The Why tab's rows drawn on a document in Node: a count against what it must reach says
// `n / target`, and once reached says so in the panel's words (`row.reached`), green.
import test from 'node:test'
import assert from 'node:assert/strict'
import { opening, whyImage, whyWindow } from '../stats.fixture.ts'
import { mounted } from './mounted.fixture.ts'

test('a count against what it must reach says n / target; once reached it says so, green', async (t) => {
  const panel = mounted(t, false)
  panel.windows.why = whyWindow([whyImage(4)])
  panel.tab('Why').dispatch('click')
  await opening()
  panel.tick(1000)
  const value = (key: string) => {
    const row = panel.byClass('t3s-row').find((one) => one.dataset.key === `why/${key}`)!
    return [row.children[1].textContent, row.children[1].className]
  }
  assert.deepEqual(value('why.sinceChange'), ['3 / 12', ''])
  assert.deepEqual(value('why.history'), ['3 / 16', ''])
  panel.windows.why = {
    ...whyWindow([whyImage(5)]),
    progress: { sinceChange: 12, forgetting: 12, images: 20, needed: 16 },
  }
  panel.tick(1000)
  assert.deepEqual(value('why.sinceChange'), ['12 ≥ 12 ✓', 't3s-ok'])
  assert.deepEqual(value('why.history'), ['20 ≥ 16 ✓', 't3s-ok'], 'counting on past it')
  panel.stop()
})
