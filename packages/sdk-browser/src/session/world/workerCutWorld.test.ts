// A world built in code whose meshes are cut in the page worker (`./workerCut.fixture.ts`), in a
// process whose main thread never loaded the module, as in a browser: the session opens on its
// meshes and a mesh added later joins. The catalogue's retained ranks live in the main thread's
// module (`hostRanks.ts`), which the session awaits before it builds its engine (`../prepare.ts`),
// since nothing else on that thread asks it (#1580).
import test from 'node:test'
import { cutInWorker } from './workerCut.fixture.ts'

test('a world of meshes cut in the page worker opens and grows, its main thread never having loaded the module', (t) =>
  cutInWorker(t))
