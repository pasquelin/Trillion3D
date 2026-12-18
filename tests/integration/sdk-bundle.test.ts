// A maths-only bundle through each entry: its minified bytes, and no platform module in it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

test('a maths-only bundle keeps baseline bytes and excludes platform modules', async () => {
  const bundle = (entry: string) =>
    build({
      stdin: {
        contents: `import { multiplyMatrix4 } from '${entry}'; console.log(multiplyMatrix4);`,
        resolveDir: new URL('../..', import.meta.url).pathname,
      },
      bundle: true,
      platform: 'browser',
      format: 'esm',
      write: false,
      metafile: true,
      treeShaking: true,
      minify: true,
    })
  const baseline = await bundle('./packages/sdk-core/src/index.ts')
  const proposed = await bundle('./packages/sdk/index.ts')
  const browserProposed = await bundle('./packages/sdk/browser.ts')
  const inputs = Object.keys(proposed.metafile.inputs)
  assert.ok(inputs.some((path) => path.endsWith('/math/src/matrix/matrix4.ts')))
  assert.ok(!inputs.some((path) => path.includes('/sdk-browser/') || path.includes('/sdk-node/')))
  // The minified bytes of a bundle of `multiplyMatrix4` alone, through each entry: the engine core,
  // the package, and its browser condition. A module whose top-level values are built by calls not
  // marked pure, or whose imports run code, shows here as bytes: a bundle that never reads a table
  // must drop it. The core's 1_547 fell to 1_371 once `ANY_NUMBER` (a `Number.MAX_VALUE` read) and
  // `PREVIEW_STORED_LAYOUTS` (a spread) became literals: neither is kept alive any more. It reads
  // 1_372 since the surface atlas's rules are built as sub-tables, each in a call marked pure: the
  // same code, one minified name a letter longer. The core's 1_373 and the browser's 3_025 since the
  // lighting's new top-level symbols, all dropped from these bundles, push one more name past a letter:
  // every kept module unchanged. The package's 1_362 since one more name past a letter, the same
  // way: the core's bundle of the same modules keeps its 1_373. The package's 1_360 since the 4×4
  // inverse's cofactors are one routine: fewer top-level names, one name a letter shorter. The
  // core's 1_371 again since the manifest's read versions are built inside a call marked pure (a
  // subtraction on an imported binding in its arguments kept the table alive) and the 2D vector's
  // scratch arrays are marked pure: neither is kept, one minified name two letters shorter. The
  // package's 1_362 since its maths entry exports Vector2 too: none of its code is kept, but the
  // module's names push two minified names a letter longer. The browser's 3_173 for the same
  // reason: its lazily initialized modules now call the 2D vector's and the modules it imports,
  // four empty initializers more, still none of their code. The browser's 3_207 since the turn of a
  // vector by a quaternion is a module of its own (`rotateVector.ts`) the quaternion module imports:
  // one lazily initialized module more, its initializer empty, none of its code kept. The core's
  // 1_372 since the modules' doors (each module's `engine.ts`) add top-level names the bundle drops:
  // the same maths kept, one minified name a letter longer. The core's 1_265, the package's 1_255
  // and the browser's 3_093 since the light record's list of fields, the transform reads' three
  // scratch arrays and the node edits' journal are marked pure: none of the three modules is kept,
  // the core's one minified name a letter longer than without the modules' doors. The browser's 3_135
  // since the node slots' journals are a module of their own (`slotJournal.ts`, its journals made in
  // calls marked pure): one lazily initialized module more, its initializer empty, none of its code
  // kept, and four minified names a letter longer.
  assert.equal(baseline.outputFiles[0].contents.length, 1_265)
  assert.equal(proposed.outputFiles[0].contents.length, 1_255)
  assert.equal(browserProposed.outputFiles[0].contents.length, 3_135)
  assert.ok(
    !Object.keys(browserProposed.metafile.inputs).some((path) => path.includes('/sdk-node/')),
  )
  const browserOutput = Object.values(browserProposed.metafile.outputs)[0]
  assert.ok(
    !Object.entries(browserOutput.inputs).some(
      ([path, contribution]) => path.includes('/sdk-browser/') && contribution.bytesInOutput > 0,
    ),
  )
})
