// #1232: a world of thousands of placements of a few props opens and draws its first image on
// WebGPU under a renderer's memory cap that the per-placement rows ran out of. #410's aerial scene
// (`bench/runner/scenes/aerial.ts`: 3 664 nodes, 38.6 M instanced triangles on a few hundred
// thousand) is cooked by this checkout's native compiler and opened in a child process at the
// boss's case (`view-rows-load.fixture.ts`, one byte range served alone). On develop with #1235
// merged (161933f0b), the rows sized by residency × placements, the child's renderer peaked at
// 579 MB before its first image; with the rows sized by what the view's cut selects, at 258 MB.
// The GPU cut draws it now, its rows a cache of what it draws and asks for (#1483). The cap sits
// between.
import test from 'node:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { aerialScene } from '../../bench/runner/scenes/aerial.ts'
import { compiled, compiler } from './world-grid.fixture.ts'
import { assertOpensUnderCap } from './view-rows-load.fixture.ts'

/** The renderer's memory cap, in MB: under the per-placement rows' peak. */
const CAP_MB = 450

/** The most voxels along an axis of a mesh's distance field. The opening reads each field's record,
 *  never its voxels, and without a GPU those of the 64 ground tiles at the default 256 take about
 *  twenty minutes of processor time, against half a minute for the rest of the cook. */
const FIELD_VOXELS = 16

/** Cooks #410's aerial scene under `root`, its distance fields coarse; returns its manifest. */
async function cookedAerial(root: string) {
  const { gltf, binary } = aerialScene(410, 3600, 600)
  const cook = {
    name: 'aerial',
    ramBudgetMb: 4096,
    simplification: 'qem-endpoints',
    meshBuild: { distanceFieldMaxResolution: FIELD_VOXELS },
  }
  return fileURLToPath(await compiled(root, { gltf, bin: binary }, cook))
}

test(
  'a world of thousands of placements opens and draws under a cap the per-placement rows passed',
  // Kept far above what it takes: a loaded machine's wall time says nothing.
  { skip: !existsSync(compiler), timeout: 900_000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'view-rows-load-'))
    t.after(() => rm(root, { recursive: true, force: true }))
    const manifest = await cookedAerial(root)
    assertOpensUnderCap(t, manifest, CAP_MB, CAP_MB)
  },
)
