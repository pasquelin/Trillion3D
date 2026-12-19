// The loading veil's stylesheet: where its count stands, so the bar keeps its place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LOADING_STYLE } from './indicatorStyle.ts'

test('the veil shows the count under its bar and keeps the count line when a step counts nothing, so the bar never jumps', () => {
  // Mutants: the count drawn between the words and the bar, or taken away when empty — the bar
  // moves up and down each time a step with no count comes and goes.
  const count = /^\.t3l-count\{([^}]*)\}/m.exec(LOADING_STYLE)?.[1] ?? ''
  assert.match(count, /order:1/, 'the count comes after the bar')
  assert.match(count, /min-height:1\.4em/, 'an empty count keeps its line')
  assert.doesNotMatch(LOADING_STYLE, /^\.t3l-count:empty/m, 'the veil never drops an empty count')
})
