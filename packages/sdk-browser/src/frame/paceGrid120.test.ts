// The frame pace held to its rule on a 120 Hz display (`paceGridRows.fixture.ts`): every 120 Hz cost
// of the round-7 review's table of the pace's law, behind CPU leads of 0, 2 and 6 ms. Expected red
// where the pace breaks the rule: each failing table lists every row that does, with its numbers.
import { gridTests } from './paceGridRows.fixture.ts'

gridTests(120, [5, 8.4, 9, 14, 20, 22, 30, 37])
