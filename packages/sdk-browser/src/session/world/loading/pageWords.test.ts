// The words a page gives the engine's loading indicator of all its worlds (`setLoadingWords`,
// `pageWords.ts`): taken alone, under a world's own key by key, by an indicator already standing at
// its next change, and taken back by giving nothing. Each test names the mutant that turns it red.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../../host/families.ts'
import { mountLoading } from './indicator.ts'
import { setLoadingWords } from './pageWords.ts'
import { LOADING_WORDS } from './steps.ts'
import { followed, page, textOf } from './indicator.fixture.ts'
import type { LoadingIndicatorOptions } from './state.ts'

/** A world's indicator on the page's canvas, its family come: its loading, and its step's words. */
async function world(t: TestContext, option?: LoadingIndicatorOptions) {
  const { canvas, boxes } = page(t)
  t.mock.method(families.loadingIndicator, 'load', async () => ({ mountLoading }))
  const loading = followed(canvas, option)
  t.after(() => loading.close())
  await new Promise((done) => setImmediate(done))
  return { loading, said: () => textOf(boxes()[0], 't3l-words') }
}

test('the page’s words alone stand for every world’s, English for the rest', async (t) => {
  // Mutant: `followLoading` reads the world's own words alone — the page's never reach it.
  t.after(() => setLoadingWords())
  setLoadingWords({ device: 'Demande de la carte graphique' })
  const { loading, said } = await world(t)
  assert.equal(said(), 'Demande de la carte graphique')
  loading.granted()
  assert.equal(said(), LOADING_WORDS.opening)
})

test('a world’s own words win over the page’s key by key', async (t) => {
  // Mutant: the page's words read first (`page?.[key] ?? own?.[key]`).
  t.after(() => setLoadingWords())
  setLoadingWords({ device: 'Page device', opening: 'Page opening' })
  const { loading, said } = await world(t, { words: { device: 'World device' } })
  assert.equal(said(), 'World device')
  loading.granted()
  assert.equal(said(), 'Page opening', 'a key the world does not give: the page’s')
})

test('words given after the indicator stands are taken at its next change; nothing takes them back', async (t) => {
  // Mutant: the words read once, as the indicator is mounted — the page's given late never shown.
  t.after(() => setLoadingWords())
  const { loading, said } = await world(t)
  assert.equal(said(), LOADING_WORDS.device)
  setLoadingWords({ opening: 'Ouverture de la vue' })
  loading.granted()
  assert.equal(said(), 'Ouverture de la vue')
  setLoadingWords()
  loading.noted('preparation', 'Reading the cache', { phase: 'manifest' })
  loading.noted('opening', 'Opening the view')
  assert.equal(said(), LOADING_WORDS.opening, 'given nothing: English again')
})
