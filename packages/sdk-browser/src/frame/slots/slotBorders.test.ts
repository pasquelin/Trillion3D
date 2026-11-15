// T5, the ambient occlusion behind its pass slot: no source of the engine outside its folder imports a
// file of it but its door (`lighting/ao/engine.ts`), and the frame reaches the door through the slots'
// table alone (`./table.ts`); its code is the family's, which `session/host/families.ts` imports on
// demand. A source the renderer imported statically would ride in every page that draws.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The browser package's sources. */
const SOURCE = fileURLToPath(new URL('../../', import.meta.url))
/** The occlusion's folder, its door and its family's entry, under `SOURCE`. */
const OCCLUSION = 'lighting/ao/'
const DOOR = 'lighting/ao/engine.ts'
const CODE = 'lighting/ao/aoCode.ts'

/** Each specifier a source imports, statically or on demand, as written. */
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*)'([^']+)'/g

/** The engine's sources, each with the files of the package it imports, relative to `SOURCE`: tests
 *  and fixtures left out. */
function imports() {
  return (readdirSync(SOURCE, { recursive: true }) as string[])
    .filter((file) => file.endsWith('.ts') && !/\.(test|fixture)\.ts$/.test(file))
    .map((file) => {
      const text = readFileSync(join(SOURCE, file), 'utf8')
      const targets = [...text.matchAll(SPECIFIER)]
        .map(([, specifier]) => specifier)
        .filter((specifier) => specifier.startsWith('.'))
        .map((specifier) => relative(SOURCE, resolve(SOURCE, dirname(file), specifier)))
      return { file, targets }
    })
}

test("no source outside the occlusion's folder imports a file of it but its door, nor its code but the families", () => {
  const crossings = imports()
    .filter(({ file }) => !file.startsWith(OCCLUSION))
    .flatMap(({ file, targets }) =>
      targets
        .filter((target) => target.startsWith(OCCLUSION) && target !== DOOR)
        .filter((target) => !(file === 'session/host/families.ts' && target === CODE))
        .map((target) => `${file} → ${target}`),
    )
  assert.deepEqual(crossings, [])
})

test("the frame reaches the occlusion's door through the pass slots' table alone", () => {
  const readers = imports()
    .filter(({ file, targets }) => file.startsWith('frame/') && targets.includes(DOOR))
    .map(({ file }) => file)
  assert.deepEqual(readers, ['frame/slots/table.ts'])
})
