// THE REST GRID's settings, part 12 of 12: the rows of the table's settings in that run of it
// (`restGridSettings.fixture.ts`, `settingsPart`).
import test from 'node:test'
import { settingsPart } from './restGridSettings.fixture.ts'

test('the rest grid, settings part 12 of 12: each setting written at rest draws every view once and rests within K; written as it is, nothing', (t) =>
  settingsPart(t, 11))
