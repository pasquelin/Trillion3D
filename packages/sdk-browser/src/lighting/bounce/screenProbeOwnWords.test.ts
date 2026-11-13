// The screen probes' code says what it does in the project's own words: no other engine's source file, setting or product named in it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

/** A source file of another code base (`name.cpp`, `.usf`, `.ush`, `.ini`), a console setting of it (`r.Name`) or its product's name. */
const FOREIGN = /\b\w+\.(?:cpp|usf|ush|ini)\b|\br\.[A-Z]\w*|\bLumen|\bBaseScalability/

test('the screen probes’ modules and their levels name no other engine’s source, setting or product', () => {
  const screen = new URL('./screen/', import.meta.url)
  const files = readdirSync(screen, { encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !/\.(?:test|fixture)\.ts$/.test(file))
    .map((file) => [file, readFileSync(new URL(file, screen), 'utf8')] as const)
  const levels = new URL('../../../../sdk-core/src/bounce/screenProbeLevels.ts', import.meta.url)
  files.push(['screenProbeLevels.ts', readFileSync(levels, 'utf8')])
  assert.ok(files.length > 40, 'every module read')
  const named = files.flatMap(([file, text]) =>
    text.split('\n').flatMap((line, at) => (FOREIGN.test(line) ? [`${file}:${at + 1}`] : [])),
  )
  assert.deepEqual(named, [])
})
