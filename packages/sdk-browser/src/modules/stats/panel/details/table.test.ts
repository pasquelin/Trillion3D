// The tables' trends: each row's last minute drawn again only when the history has a new second,
// never at each report; every trend's canvas measured once, its size the style's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { opening } from '../../stats.fixture.ts'
import { FakeElement } from '../dom.fixture.ts'
import { mounted } from '../mounted.fixture.ts'

test("a row's trend is drawn again only when the history has a new second, its canvas measured once", async (t) => {
  let drawn = 0
  t.mock.method(FakeElement.prototype, 'getContext', function (this: FakeElement) {
    if (this.className === 't3x-trend') drawn++
    return null
  })
  const panel = mounted(t, false)
  await opening()
  panel.tick(1000)
  panel.openDetails()
  await opening()
  panel.tick(1000)
  panel.tab('GPU').dispatch('click')
  const trends = panel.byClass('t3x-trend')
  assert.ok(trends.length > 0 && drawn === trends.length, 'each row drawn once shown')
  drawn = 0
  panel.tick(250)
  panel.tick(250)
  assert.equal(drawn, 0, 'reports with no new second: nothing drawn again')
  const width = trends[0].width
  trends[0].clientWidth = 50
  panel.tick(500)
  assert.equal(drawn, trends.length, 'a new second: each trend drawn again')
  assert.equal(trends[0].width, width, 'at the size measured once, no layout read again')
  panel.stop()
})
