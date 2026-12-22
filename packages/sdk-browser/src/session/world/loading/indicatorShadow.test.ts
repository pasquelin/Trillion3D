// The loading indicator (`indicator.ts`) stands apart from the page's style: its elements in a
// shadow root of one box, placed from the initial values, words that read against the veil, the
// page's hiding and writing direction kept, and one stylesheet shared where the browser builds
// one. Each test names the mutant that turns it red.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FakeElement } from '../../../modules/stats/panel/kit.fixture.ts'
import { mountLoading } from './indicator.ts'
import { LOADING_STYLE } from './indicatorStyle.ts'
import { page, state, wordsOf } from './indicator.fixture.ts'
import { luminance } from '../../../../../math/src/color/luminance.fixture.ts'
import { srgbToLinear } from '../../../../../math/src/color/color.ts'

/** A colour `#rrggbb` or `rgba(r,g,b,a)` of the stylesheet: its channels 0–255 and its alpha. */
function colourOf(text: string) {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(text)
  if (hex) return { rgb: hex.slice(1).map((pair) => parseInt(pair, 16)), alpha: 1 }
  const [r, g, b, alpha] = /rgba\(([^)]*)\)/.exec(text)![1].split(',').map(Number)
  return { rgb: [r, g, b], alpha }
}

/** The WCAG contrast ratio of two opaque colours, by their relative luminance. */
function contrast(a: number[], b: number[]) {
  const relative = (rgb: number[]) => {
    const [r, g, b] = rgb.map((c) => srgbToLinear(c / 255))
    return luminance(r, g, b)
  }
  const [hi, lo] = [relative(a), relative(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('no rule of the page reaches the indicator: its words, count and bar stand together in its own shadow root', (t) => {
  // Mutants: the elements appended in the page's tree, where a page's
  // `p { position: absolute; top: 0; color: … }` for its credit line — or any rule outranking one
  // class — pulls the step's words to the canvas' top edge in the page's colour, far from the bar;
  // the box styled by a class a page's `div` rule can outweigh; the words below the bar.
  const { canvas, body, boxes } = page(t)
  mountLoading(canvas, wordsOf()).show(state())
  const [box] = boxes()
  assert.deepEqual(
    body.children.map((element) => element.tagName),
    ['canvas', 'div'],
    'the box is the one element the page’s tree gets',
  )
  assert.equal(box.children.length, 0, 'nothing of the indicator in the page’s tree')
  const shadow = box.shadowRoot
  assert.ok(shadow, 'its elements in a shadow root of the box')
  assert.deepEqual(
    shadow.children.map((element) => element.tagName),
    ['style', 'div'],
  )
  const [style, group] = shadow.children
  assert.equal(style.textContent, LOADING_STYLE)
  assert.equal(group.className, 't3l-box')
  assert.deepEqual(
    group.children.map((element) => element.className),
    ['t3l-head', 't3l-count', 't3l-bar'],
    'the words above the count above the bar, one group',
  )
  assert.deepEqual(
    group.children[0].children.map((element) => element.className),
    ['t3l-words', 't3l-share'],
    'the share of the opening beside the words',
  )
  // The group centred, words and bar together; the box placed inline from the initial values, each
  // `!important`: no page rule moves it, lends it a margin, a colour or a font.
  assert.match(
    LOADING_STYLE,
    /\.t3l-box\{[^}]*flex-direction:column;align-items:center;justify-content:center/,
  )
  assert.match(
    String(box.style.cssText),
    /^all:initial!important;[^']*position:absolute!important;/,
  )
  // Words that read: an explicit size and colour, against the veil laid over a white image.
  const rule = /\.t3l-box\{([^}]*)\}/.exec(LOADING_STYLE)![1]
  const fontPx = Number(/font:(\d+)px/.exec(rule)![1])
  assert.ok(fontPx >= 13, `${fontPx}px`)
  const ink = colourOf(/;color:([^;]+);/.exec(rule)![1]).rgb
  const veil = colourOf(/data-mode=veil\][^{]*\{background:([^}]+)\}/.exec(LOADING_STYLE)![1])
  const over = veil.rgb.map((c) => c * veil.alpha + 255 * (1 - veil.alpha))
  assert.ok(contrast(ink, over) >= 4.5, `contrast ${contrast(ink, over).toFixed(2)}`)
})

test('the box keeps the page’s hiding, none of its pseudo-elements, and reads its writing direction', (t) => {
  // Mutants: `all:initial` alone forces `visibility: visible` — a panel the page hides with
  // `visibility: hidden` keeps its veil —; a page's `div::before { content: '•' }` drawn into the
  // box; the line's words held off the left edge whatever the direction, against an
  // `<html dir=rtl>` page's start.
  const { canvas, boxes } = page(t)
  mountLoading(canvas, wordsOf()).show(state())
  assert.match(
    String(boxes()[0].style.cssText),
    /^all:initial!important;visibility:inherit!important;/,
  )
  assert.ok(LOADING_STYLE.includes(':host::before,:host::after{content:none!important}'))
  const line = /:host\(\[data-mode=line\]\) \.t3l-words,[^{]*\{([^}]*)\}/.exec(LOADING_STYLE)![1]
  assert.match(line, /margin:0 0 \.4em;margin-inline-start:\.6em/)
})

test('where the browser constructs stylesheets, every indicator adopts one shared sheet: a page’s strict style policy blocks no `<style>` of it', (t) => {
  // Mutants: an inline `<style>` alone, which a `style-src` without 'unsafe-inline' blocks — the
  // veil in the browser's defaults —; a sheet made per indicator.
  class Sheet {
    text = ''
    replaceSync(text: string) {
      this.text = text
    }
  }
  const had = Object.getOwnPropertyDescriptor(globalThis, 'CSSStyleSheet')
  Object.defineProperty(globalThis, 'CSSStyleSheet', { configurable: true, value: Sheet })
  t.after(() =>
    had
      ? Object.defineProperty(globalThis, 'CSSStyleSheet', had)
      : Reflect.deleteProperty(globalThis, 'CSSStyleSheet'),
  )
  const { canvas, boxes } = page(t)
  mountLoading(canvas, wordsOf()).show(state())
  mountLoading(canvas, wordsOf()).show(state())
  const roots = boxes().map(
    (box) => box.shadowRoot as FakeElement & { adoptedStyleSheets: Sheet[] },
  )
  assert.equal(roots.length, 2)
  for (const root of roots) {
    assert.deepEqual(
      root.children.map((element) => element.tagName),
      ['div'],
      'no <style>',
    )
    assert.equal(root.adoptedStyleSheets.length, 1)
    assert.equal(root.adoptedStyleSheets[0].text, LOADING_STYLE)
  }
  assert.equal(roots[0].adoptedStyleSheets[0], roots[1].adoptedStyleSheets[0], 'one sheet shared')
})
