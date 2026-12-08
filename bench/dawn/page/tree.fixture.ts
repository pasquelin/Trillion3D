// A tree of files written under a fresh folder for one test, removed after it.
import type { TestContext } from 'node:test'
import { plantedTree } from '../../../scripts/build/plantedPackage.fixture.ts'

/** Writes `files` (repository path → text) under a fresh folder, removed after the test `t`; the folder. */
export const tree = (t: TestContext, files: Record<string, string>) =>
  plantedTree(t, 'bench-tree-', files)
