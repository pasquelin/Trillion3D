// What the site's tests read of the bench — a page's run (`page.ts`, `readPage`), its document
// (`dom.ts`, `installBrowser`) and its workers (`../../kit/worker.ts`) — compiles without the Dawn
// machine: no module they name, types included, reaches the machine (`../machine/`), its frames
// (`../capture/frames.ts`) or the `webgpu` package, which the site does not install. The engine's
// modules are the site's own and are not walked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { candidates, moduleReferences } from '../../../scripts/check/import-facts.ts'

/** What a module the site compiles never reaches. */
const MACHINE = [/^bench\/dawn\/machine\//, /^bench\/dawn\/capture\/frames\.ts$/]
const WEBGPU = /^webgpu(?:\/|$)/

/** Each way from `entries` to the machine, by the modules they name as the compiler reads them
 *  (`moduleReferences`: values and types, re-exports, `import()`), as `a → b → c`. */
function machineReached(entries: readonly string[]) {
  const seen = new Set<string>(),
    found: string[] = []
  const visit = (file: string, path: readonly string[]) => {
    if (seen.has(file)) return
    seen.add(file)
    const content = readFileSync(join(REPOSITORY_ROOT, file), 'utf8')
    for (const { specifier, form } of moduleReferences(file, content)) {
      if (specifier === null || form === 'new URL()') continue
      if (WEBGPU.test(specifier)) {
        found.push([...path, file, specifier].join(' → '))
        continue
      }
      const target = candidates(file, specifier).find((at) => existsSync(join(REPOSITORY_ROOT, at)))
      if (!target || target.startsWith('packages/')) continue
      if (MACHINE.some((pattern) => pattern.test(target)))
        found.push([...path, file, target].join(' → '))
      else visit(target, [...path, file])
    }
  }
  for (const entry of entries) visit(entry, [])
  return found
}

test('the page’s run, its document and its workers reach neither the Dawn machine nor webgpu', () => {
  const entries = ['bench/dawn/page/page.ts', 'bench/dawn/page/dom.ts', 'bench/kit/worker.ts']
  assert.deepEqual(machineReached(entries), [])
})

test('the walk names the way a play takes to the machine', () => {
  const ways = machineReached(['bench/dawn/runs/finishScript.ts'])
  assert.ok(
    ways.includes('bench/dawn/runs/finishScript.ts → bench/dawn/capture/frames.ts'),
    ways.join('\n'),
  )
})
