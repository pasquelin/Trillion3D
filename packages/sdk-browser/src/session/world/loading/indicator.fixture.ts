// The engine's loading indicator as its tests drive it (`indicator.ts`, `follow.ts`): a page in the
// stats panel's document under Node with a canvas in it, a state of a world's loading, a world's
// loading on that canvas, and the text an element of the indicator shows.
import type { TestContext } from 'node:test'
import { FakeElement, findAll, installDocument } from '../../../modules/stats/panel/kit.fixture.ts'
import { worldLoadingOf } from './follow.ts'
import type { LoadingIndicatorOptions, LoadingWords, WorldLoading } from './state.ts'
import { LOADING_WORDS } from './steps.ts'
import { families } from '../../host/families.ts'
import { mountLoading } from './indicator.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

/** The page: its body, a canvas in it laid out at 10, 20, 640 × 360, and the intervals running —
 *  none, ever: the indicator counts no time of its own. */
export function page(t: TestContext) {
  const doc = installDocument()
  t.after(doc.restore)
  const canvas = Object.assign(new FakeElement('canvas'), {
    ...{ offsetLeft: 10, offsetTop: 20, offsetWidth: 640, offsetHeight: 360 },
    ownerDocument: { defaultView: {} },
  })
  Object.defineProperty(canvas, 'parentElement', { get: () => canvas.parent })
  doc.body.append(canvas)
  const timers = new Set<number>()
  let next = 0
  t.mock.method(globalThis, 'setInterval', () => (timers.add(++next), next))
  t.mock.method(globalThis, 'clearInterval', (id: number) => void timers.delete(id))
  const boxes = () => findAll(doc.body, (element) => element.className === 't3l')
  return {
    canvas: canvas as unknown as HTMLCanvasElement & FakeElement,
    body: doc.body,
    timers,
    boxes,
  }
}

/** A state of a world's loading: a step of the opening by default, none of it done. */
export const state = (over: Partial<WorldLoading> = {}): WorldLoading => ({
  ...{
    step: 'shadowPipelines',
    words: LOADING_WORDS.shadowPipelines,
    completed: null,
    total: null,
  },
  ...{ progress: 0, waiting: true, opening: true, fault: null, ...over },
})
export const IDLE = state({ step: null, words: '', progress: 1, waiting: false, opening: false })
/** A world's loading on `canvas`, as its world makes it (`worldLoadingOf`), the indicator `option`
 *  asked: no frame drawn, its device asked and never granted. */
export const followed = (canvas: HTMLCanvasElement, option?: LoadingIndicatorOptions) =>
  worldLoadingOf(
    { canvas, frames: { add: () => () => {} }, device: { ready: new Promise(() => {}) } },
    { loadingIndicator: option },
    undefined,
  )
export const textOf = (box: FakeElement, className: string) =>
  findAll(box, (element) => element.className === className)[0]?.textContent

/** A world's loading on the page's canvas (`followed`), the indicator `option` asked, its family
 *  come and mounted: the page, the loading, and the words its indicator shows. */
export async function shownIndicator(t: TestContext, option?: LoadingIndicatorOptions) {
  const shown = page(t)
  t.mock.method(families.loadingIndicator, 'load', async () => ({ mountLoading }))
  const loading = followed(shown.canvas, option)
  await turns(1)
  // The words as the indicator writes them: at the end of the task its changes came in (`follow.ts`).
  const said = async () => (await turns(1), textOf(shown.boxes()[0], 't3l-words'))
  return { ...shown, loading, said }
}

/** The indicator's words read from `words`, as a world hands them (`follow.ts`); none, English. */
export const wordsOf =
  (words: LoadingWords = {}) =>
  (key: keyof LoadingWords) =>
    words[key]
