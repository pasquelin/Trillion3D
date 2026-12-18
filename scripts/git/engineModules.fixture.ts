// The engine's own modules as the tests of what they name read them.
import { filesUnder, isTestModule } from './repository-files.ts'

/** The TypeScript modules under `packages` the engine runs — no declaration, no test module —, the
 *  folders `skip` names left out. */
export const engineModules = (packages: string, skip: Parameters<typeof filesUnder>[1]) =>
  filesUnder(packages, skip).filter(
    (path) => /\.m?ts$/.test(path) && !path.endsWith('.d.ts') && !isTestModule(path),
  )
