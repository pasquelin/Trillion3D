// The words a page gives the engine's loading indicator of all its worlds (`setLoadingWords`,
// `pageWords.ts`): taken alone, under a world's own key by key, by an indicator already standing at
// its next change, and taken back by giving nothing. Each test names the mutant that turns it red.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setLoadingWords } from './pageWords.ts'
import { LOADING_WORDS } from './steps.ts'
import { shownIndicator } from './indicator.fixture.ts'
import type { LoadingIndicatorOptions } from './state.ts'

/** A world's indicator on the page's canvas, its family come: its loading, and its step's words. */
async function world(t: TestContext, option?: LoadingIndicatorOptions) {
  const shown = await shownIndicator(t, option)
  t.after(() => shown.loading.close())
  return shown
}

/** The words of the page and of a world, and what the world's indicator says at its device step and
 *  once granted, each case with the mutant that turns it red. */
const GIVEN = [
  {
    // Mutant: `followLoading` reads the world's own words alone — the page's never reach it.
    name: 'the page’s words alone stand for every world’s, English for the rest',
    page: { device: 'Page device' },
    option: undefined,
    device: 'Page device',
    opening: LOADING_WORDS.opening,
  },
  {
    // Mutant: the page's words read first (`page?.[key] ?? own?.[key]`); the opening, a key the
    // world does not give, the page's.
    name: 'a world’s own words win over the page’s key by key',
    page: { device: 'Page device', opening: 'Page opening' },
    option: { words: { device: 'World device' } },
    device: 'World device',
    opening: 'Page opening',
  },
]

for (const { name, page, option, device, opening } of GIVEN)
  test(name, async (t) => {
    t.after(() => setLoadingWords())
    setLoadingWords(page)
    const { loading, said } = await world(t, option)
    assert.equal(await said(), device)
    loading.granted()
    assert.equal(await said(), opening)
  })

test('words given after the indicator stands are taken at its next change; nothing takes them back', async (t) => {
  // Mutant: the words read once, as the indicator is mounted — the page's given late never shown.
  t.after(() => setLoadingWords())
  const { loading, said } = await world(t)
  assert.equal(await said(), LOADING_WORDS.device)
  setLoadingWords({ opening: 'Page opening' })
  loading.granted()
  assert.equal(await said(), 'Page opening')
  setLoadingWords()
  loading.noted('preparation', 'Reading the cache', { phase: 'manifest' })
  loading.noted('opening', 'Opening the view')
  assert.equal(await said(), LOADING_WORDS.opening, 'given nothing: English again')
})
