// The panel's stylesheet: the folded panel a host dresses through custom properties, the open one
// keeping its surface.
import test from 'node:test'
import assert from 'node:assert/strict'
import { STYLE } from './style.ts'

/** The declarations of the stylesheet's first rule of exactly `selector`, by property, whitespace folded. */
function rule(selector: string) {
  const at = STYLE.indexOf(`\n${selector}{`)
  assert.ok(at >= 0, `the rule ${selector}`)
  const body = STYLE.slice(at + selector.length + 2, STYLE.indexOf('}', at)).replace(/\s+/g, ' ')
  const declarations = new Map<string, string>()
  for (const part of body.split(/;(?![^(]*\))/)) {
    const colon = part.indexOf(':')
    if (colon > 0) declarations.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim())
  }
  return declarations
}

/** A value with each folded property replaced by what stands for it: what a page that sets none sees. */
const unset = (value = '') =>
  value.replace(/var\(--t3s-folded-[\w-]+,((?:[^()]|\([^()]*\))*)\)/g, '$1')

const FOLDED = rule('.t3s[data-compact]'),
  OPEN = rule('.t3s'),
  FRAME = rule('.t3s-frame'),
  RULE = rule('.t3s[data-compact] .t3s-cg,.t3s[data-compact] .t3s-clock')

/** Each folded property, the declaration that reads it and the value a page that sets none sees: the
 *  open panel's, the frame's verdicts, no blur and the rule as thin as before. */
const READS: [name: string, declaration: string, unset: string | undefined][] = [
  ['surface', 'background', OPEN.get('background')],
  ['border', 'border', OPEN.get('border')],
  ['shadow', 'box-shadow', OPEN.get('box-shadow')],
  ['radius', 'border-radius', OPEN.get('border-radius')],
  ['text', 'color', OPEN.get('color')],
  ['text-shadow', 'text-shadow', OPEN.get('text-shadow')],
  ['ok', '--ok', FRAME.get('--ok')],
  ['warn', '--warn', FRAME.get('--warn')],
  ['bad', '--bad', FRAME.get('--bad')],
  ['blur', 'backdrop-filter', 'none'],
]

test('the folded panel reads each of its custom properties, the instruments’ own value where the page sets none', () => {
  for (const [name, declaration, own] of READS) {
    const value = FOLDED.get(declaration)
    assert.ok(value?.includes(`var(--t3s-folded-${name},`), name)
    assert.equal(unset(value), own, name)
  }
  const line = RULE.get('border-inline-start')
  assert.ok(line?.includes('var(--t3s-folded-rule,'), 'rule')
  assert.equal(unset(line), '1px solid rgba(255,255,255,.16)', 'the thin rule, as before')
})

test('open, the panel keeps its one surface: no rule but the folded panel’s reads a folded property', () => {
  const outside = STYLE.replace(/\.t3s\[data-compact\][^{]*\{[^}]*\}/g, '')
  assert.ok(!outside.includes('--t3s-folded-'), 'only the folded panel is dressed by the page')
})

test('the systems’ folded group keeps a mark of its fold: a chevron turned once it is open', () => {
  const mark = rule('.t3s-systems>summary::before')
  assert.ok(mark.get('content'), 'a mark drawn before the title')
  assert.ok(rule('.t3s-systems[open]>summary::before').get('transform'), 'turned once open')
})
