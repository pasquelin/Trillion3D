// A lock file's place for the machine's lock tests (`heavy-lock.test.ts`, `machine-lock.test.ts`).
import type { TestContext } from 'node:test'
import { join } from 'node:path'
import { plantedTree } from '../build/plantedPackage.fixture.ts'

/** The path of the lock file `name` in a throwaway folder removed when test `t` ends. */
export const lockPath = (t: TestContext, name: string) =>
  join(plantedTree(t, 'trillion3d-lock-', {}), name)
