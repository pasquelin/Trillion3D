// The frame pace held to its rule on a 90 Hz display (`paceGridRows.fixture.ts`): every 90 Hz cost of
// the round-7 review's table of the pace's law, behind CPU leads of 0, 2 and 6 ms. Expected red
// where the pace breaks the rule: each failing table lists every row that does, with its numbers.
import { gridTests } from './paceGridRows.fixture.ts'

gridTests(90, [7, 10, 12, 20])
