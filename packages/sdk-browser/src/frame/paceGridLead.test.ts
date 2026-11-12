// The frame pace behind a CPU lead whose mean fits a refresh and whose mean and two deviations pass
// it (`paceGridRows.fixture.ts` `swayTests`): only the lead's mean bounds a schedule, its spread is a
// late start the delay's slack absorbs. 7.2 ± 1.5 ms of script behind 8.9 ms of GPU at 120 Hz (the
// light load of the vehicle cadence proof): about 100 images a second at one delay, never 60; and
// 6 ± 0.8 ms behind 7 ms at 144 Hz.
import { swayTests } from './paceGridRows.fixture.ts'

swayTests([
  [120, 8.9, 7.2, 1.5],
  [144, 7, 6, 0.8],
])
