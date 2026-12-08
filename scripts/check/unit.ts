import { ownSubmoduleFiles, repositoryFiles, requireOwnSubmodule } from '../git/repository-files.ts'
import { compileCaches } from '../native/scene-caches.ts'
import { isUnitTest, runUnitTests } from './unit-tests.ts'

const found = repositoryFiles()
if (!found) throw new Error('Not a Git repository.')
// The physics module's own tests too, git listing no submodule's content; the engine's tests read
// its files as well.
requireOwnSubmodule()
const files = [...found, ...ownSubmoduleFiles()].filter(isUnitTest)
if (!files.length) throw new Error('No maintained unit tests found.')
compileCaches()
// One heavy step on the machine, capped locally (`scripts/native/heavy-lock.ts`, `testRunFlags`).
runUnitTests(files)
