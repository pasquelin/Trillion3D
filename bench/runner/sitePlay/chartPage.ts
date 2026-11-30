// The page of an engine chart (#1598, `bench/kit/charts/`) as the site play serves it (`--chart <id>`):
// built over the runtime the play builds (`runtime.ts`), as an example page is made — a canvas, the
// engine and the kit from `../runtime/`, the world created, the chart dressed with the engine's
// families and its controls handed to the kit's panel —, the charts' index of the chosen engine
// bundled beside it. No file of the site is needed or written; the panel opens on `?workbench` as
// on an example.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'

/** The charts' index in an engine's sources. */
const INDEX = 'bench/kit/charts/index.ts'
/** The bundle of the index beside the pages. */
const BUNDLE = 'charts'

/** The page of the chart `id`: the world, the chart dressed in it, its controls in the kit's panel.
 *  The world asks no render scale, as the site's pages ask none (`site/examples/a-first-world.html`
 *  of the site): the engine's own resolution, the panel's Auto, which the cadence check reads. */
export function chartPageHtml(id: string) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${id}</title>
    <style>
      html, body { margin: 0; height: 100%; background: #5e5e5e; }
      canvas { display: block; width: 100%; height: 100%; }
    </style>
  </head>
  <body>
    <canvas id="view"></canvas>
    <script type="module">
      import * as engine from '../runtime/engine.js';
      import { controls } from '../runtime/kit.js';
      import { CHARTS, serveFiles } from './${BUNDLE}.js';
      const chart = CHARTS.find((each) => each.id === ${JSON.stringify(id)});
      document.title = chart.title;
      const world = engine.createWorld('view');
      // The engine's families, and the page's answer to the reads of a folder held in memory.
      controls(chart.controls ?? {}, chart.dress(world, { ...engine, serveFiles }).onChange);
    </script>
  </body>
</html>
`
}

/** The ids of the charts `engine`'s sources list, in their order; an engine whose sources hold no
 *  charts' index — a commit before the charts — refused by name before any import. */
export async function chartIds(engine: string) {
  const index = join(engine, INDEX)
  if (!existsSync(index))
    throw new Error(`SITE_PLAY_CHART: the engine at ${engine} holds no charts' index (${INDEX})`)
  const { CHARTS } = (await import(pathToFileURL(index).href)) as {
    CHARTS: readonly { id: string }[]
  }
  return CHARTS.map(({ id }) => id)
}

/** Builds the page of the chart `id` of `engine`'s sources into `outdir`: its index bundled for the
 *  browser beside it. Refused by name for a chart the index does not list. */
export async function buildChartPage(engine: string, id: string, outdir: string) {
  const ids = await chartIds(engine)
  if (!ids.includes(id))
    throw new Error(`SITE_PLAY_CHART: no chart ${id}; the engine's charts are ${ids.join(', ')}`)
  mkdirSync(outdir, { recursive: true })
  await build({
    entryPoints: { [BUNDLE]: join(engine, INDEX) },
    outdir,
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    nodePaths: [join(REPOSITORY_ROOT, 'node_modules')],
    logLevel: 'warning',
  })
  writeFileSync(join(outdir, `${id}.html`), chartPageHtml(id))
}
