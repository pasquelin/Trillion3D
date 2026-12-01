// A chart's page as the site play builds it (`chartPage.ts`): the chart of its id dressed in a world
// of the runtime's engine, its controls in the runtime's kit; the engine's charts read from its
// index; a chart the index does not list, or an engine with no index, refused before anything is
// built or written.
import test from 'node:test'
import assert from 'node:assert/strict'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { CHARTS } from '../../kit/charts/index.ts'
import { buildChartPage, chartIds, chartPageHtml } from './chartPage.ts'

test('a chart’s page dresses the chart of its id with the runtime’s engine and kit', () => {
  const html = chartPageHtml('cadence')
  assert.match(html, /import \* as engine from '\.\.\/runtime\/engine\.js'/)
  assert.match(html, /import \{ controls \} from '\.\.\/runtime\/kit\.js'/)
  assert.match(html, /each\.id === "cadence"/)
  // No render scale asked, as a page of the site asks none: the engine's own resolution.
  assert.match(html, /engine\.createWorld\('view'\);/)
  assert.match(
    html,
    /controls\(chart\.controls \?\? \{\}, chart\.dress\(world, engine\)\.onChange\)/,
  )
})

// Mutant: a name of this engine's index alone imported by the page, red: an engine measured beside
// it (a before/after's reference) whose index lacks that name fails at link time and makes no world.
test('a chart’s page imports from the charts’ index only what every engine’s index exports', () => {
  const html = chartPageHtml('cadence')
  const fromIndex = [...html.matchAll(/import \{([^}]*)\} from '\.\/charts\.js'/g)]
  assert.deepEqual(
    fromIndex.map(([, names]) => names!.trim()),
    ['CHARTS'],
  )
})

// Mutant: the id checked against nothing, red on the refusal.
test('the engine’s charts are its index’s, and one it does not list is refused before any build', async () => {
  const ids = CHARTS.map(({ id }) => id)
  assert.deepEqual(await chartIds(REPOSITORY_ROOT), ids)
  // The refusal names the index's charts, in its order: none is typed here.
  await assert.rejects(buildChartPage(REPOSITORY_ROOT, 'no-such-chart', '/nowhere'), {
    message: `SITE_PLAY_CHART: no chart no-such-chart; the engine's charts are ${ids.join(', ')}`,
  })
})

// Mutant: the index imported unchecked, red on the module error.
test('an engine whose sources hold no charts’ index is refused by name, before any import', async () => {
  await assert.rejects(chartIds('/nowhere'), {
    message:
      "SITE_PLAY_CHART: the engine at /nowhere holds no charts' index (bench/kit/charts/index.ts)",
  })
  await assert.rejects(buildChartPage('/nowhere', 'cadence', '/nowhere/out'), /SITE_PLAY_CHART/)
})
