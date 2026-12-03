// The image the view probes' screen stage reads (`imageReads`, `frame.ts`): the kept lit image, under every view.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('the view probes trace the screen under the view of the indirect diffuse light', () => {
  // Their screen stage reads the kept image, beauty's under every view: no view turns it off.
  const frame = readFileSync(new URL('./frame.ts', import.meta.url), 'utf8')
  const from = frame.indexOf('function imageReads(')
  const to = frame.indexOf('read.velocity', from)
  const reads = frame.slice(from, to)
  assert.ok(from >= 0 && to > from)
  assert.match(reads, /read\.screen = screenTraceable\(reflection\.frame, held\)\n/)
  assert.doesNotMatch(reads, /lightViewCode|LIGHT_VIEW/)
})
