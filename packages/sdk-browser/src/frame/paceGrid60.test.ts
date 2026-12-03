// The frame pace held to its rule on a 60 Hz display (`paceGridRows.fixture.ts`): every 60 Hz cost of
// the round-7 review's table of the pace's law, behind CPU leads of 0, 2 and 6 ms. Expected red
// where the pace breaks the rule: each failing table lists every row that does, with its numbers.
import { gridTests } from './paceGridRows.fixture.ts'

gridTests(60, [8, 14, 16.2, 17.5, 20, 25, 31.8, 34, 43, 60])
