// The frame reaches each row's door — the ambient occlusion's
// (`modules/ambientOcclusion/engine.ts`), the path tracer's (`modules/pathTracing/engine.ts`), the
// decals' (`modules/decals/engine.ts`) — through the
// pass slots' table alone (`./table.ts`): its rows are the renderer's one reading of a drawing
// module. Each module's border itself — its doors, its kits, its code loaded by the families alone —
// is `check:module-borders`' (`scripts/check/module-doors.ts`, `MODULES`); this test reads each
// source as that gate does (`moduleReferences`), type references included.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { candidates, moduleReferences } from '../../../../../scripts/check/import-facts.ts'

/** The repository's root, which the gate's paths are relative to. */
const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const FRAME = 'packages/sdk-browser/src/frame/'
const DOORS = [
  'packages/sdk-browser/src/modules/ambientOcclusion/engine.ts',
  'packages/sdk-browser/src/modules/pathTracing/engine.ts',
  'packages/sdk-browser/src/modules/decals/engine.ts',
]

/** Whether `specifier`, imported by `file`, names one of the rows' doors. */
const namesDoor = (file: string, specifier: string) =>
  candidates(file, specifier).some((path) => DOORS.includes(path))

test("the frame reaches each row's door through the pass slots' table alone", () => {
  const sources = (readdirSync(ROOT + FRAME, { recursive: true }) as string[])
    .filter((file) => file.endsWith('.ts') && !/\.(test|fixture)\.ts$/.test(file))
    .map((file) => FRAME + file)
  const readers = sources.filter((file) =>
    moduleReferences(file, readFileSync(ROOT + file, 'utf8')).some(
      ({ specifier }) => specifier !== null && namesDoor(file, specifier),
    ),
  )
  assert.deepEqual(readers, [`${FRAME}slots/table.ts`])
})
