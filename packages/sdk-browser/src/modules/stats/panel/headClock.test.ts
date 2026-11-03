// The panel's clock: the image shown, its number in the world and its time since the world
// started (`#image · mm:ss.mmm`), in the header; paused, it stays on the image the display froze
// on, whatever the viewer reads meanwhile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mounted } from './mounted.fixture.ts'
import { clockText } from './render.ts'

test('a time since the world started reads as a clock, past an hour too', () => {
  assert.equal(clockText(42, 61_234.6), '#42 · 01:01.234')
  assert.equal(clockText(7, 3_723_004), '#7 · 1:02:03.004')
  assert.equal(clockText(3, null), '#3', 'no world: the number alone')
  assert.equal(clockText(null, null), '', 'before a frame')
})

test("the header shows the image shown; paused, it stays on the display's image", (t) => {
  const panel = mounted(t, false)
  const clock = () => panel.byClass('t3s-clock')[0].textContent
  const click = (name: RegExp) =>
    panel
      .byClass('t3s-ctl')
      .find((button) => name.test(button.textContent))!
      .dispatch('click')
  panel.frame(false, { image: 42, imageAtMs: 61_234 })
  panel.tick()
  assert.equal(clock(), '#42 · 01:01.234')
  click(/Pause/)
  panel.frame(false, { image: 43, imageAtMs: 61_251 })
  panel.tick(1000)
  assert.equal(clock(), '#42 · 01:01.234', 'paused: the image the display froze on')
  // A control the viewer uses while paused reads a report again: the frame shown stays.
  click(/Reset/)
  assert.equal(clock(), '#42 · 01:01.234', 'a reread while paused keeps the frozen image')
  click(/Resume/)
  panel.tick(1000)
  assert.equal(clock(), '#43 · 01:01.251')
  panel.stop()
})
