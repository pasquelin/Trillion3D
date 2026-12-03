import { make } from '../dom.ts'
import type { PanelWords } from '../panelWords.ts'
import { DETAILS_TABS, type DetailsTab } from './tabs.ts'

/** The details window's elements, made once: the window, its title and its close, the tabs down its
 *  left side, the body that scrolls, one pane per tab. */
export interface DetailsParts {
  root: HTMLElement
  title: HTMLElement
  close: HTMLButtonElement
  buttons: Map<DetailsTab, HTMLButtonElement>
  body: HTMLElement
  panes: Map<DetailsTab, HTMLElement>
}

/** The tabs down the left side, each a control of the panel's (`t3s-ctl`: its height, its edge,
 *  its accent once selected) named by its words (`tab.<id>`), its hint its title; one pane each in
 *  the body, hidden but the open one's. */
function buildTabs({ word, labelOf }: PanelWords) {
  const nav = make('nav', 't3x-tabs')
  nav.setAttribute('role', 'tablist')
  nav.setAttribute('aria-orientation', 'vertical')
  const body = make('div', 't3x-body')
  body.setAttribute('role', 'tabpanel')
  const buttons = new Map<DetailsTab, HTMLButtonElement>()
  const panes = new Map<DetailsTab, HTMLElement>()
  for (const id of DETAILS_TABS) {
    const button = make('button', 't3s-ctl t3x-tab', labelOf(`tab.${id}`))
    button.type = 'button'
    button.title = word(`tab.${id}`, 'hint')
    button.setAttribute('role', 'tab')
    buttons.set(id, button)
    nav.append(button)
    const pane = make('div', 't3x-pane')
    pane.dataset.tab = id
    pane.hidden = true
    panes.set(id, pane)
    body.append(pane)
  }
  return { nav, body, buttons, panes }
}

/**
 * The details window: a large window over the view (about 80 % of it), hidden till it opens, its
 * title and its close (×) at its top, its tabs down its left side (`DETAILS_TABS`), its body
 * scrolling on its own. Each pane is filled by its tab's view (`./details.ts`).
 */
export function buildDetails(words: PanelWords): DetailsParts {
  const root = make('section', 't3x')
  root.hidden = true
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-label', words.labelOf('details.label'))
  const head = make('div', 't3x-head')
  const title = make('b', '', words.labelOf('details.label'))
  title.title = words.word('details.label', 'hint')
  const close = make('button', 't3s-ctl t3x-close', '×')
  close.type = 'button'
  close.title = words.word('details.close', 'hint')
  close.setAttribute('aria-label', words.labelOf('details.close'))
  head.append(title, close)
  const { nav, body, buttons, panes } = buildTabs(words)
  const main = make('div', 't3x-main')
  main.append(nav, body)
  root.append(head, main)
  return { root, title, close, buttons, body, panes }
}
