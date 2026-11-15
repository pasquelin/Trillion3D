// The frame reaches the ambient occlusion's door (`lighting/ao/engine.ts`) through the pass slots'
// table alone (`./table.ts`): its rows are the renderer's one reading of a drawing module. The
// occlusion's border itself — its door, its kits, its code loaded by the families alone — is
// `check:module-borders`' (`scripts/check/module-doors.ts`, `MODULES`); this test reads each source
// as that gate does (`moduleReferences`), type references included.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { candidates, moduleReferences } from '../../../../../scripts/check/import-facts.ts'

/** The repository's root, which the gate's paths are relative to. */
const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const FRAME = 'packages/sdk-browser/src/frame/'
const DOOR = 'packages/sdk-browser/src/lighting/ao/engine.ts'

test("the frame reaches the occlusion's door through the pass slots' table alone", () => {
  const sources = (readdirSync(ROOT + FRAME, { recursive: true }) as string[])
    .filter((file) => file.endsWith('.ts') && !/\.(test|fixture)\.ts$/.test(file))
    .map((file) => FRAME + file)
  const readers = sources.filter((file) =>
    moduleReferences(file, readFileSync(ROOT + file, 'utf8')).some(
      ({ specifier }) => specifier !== null && candidates(file, specifier).includes(DOOR),
    ),
  )
  assert.deepEqual(readers, [`${FRAME}slots/table.ts`])
})
