/** Regenerate the original skinned figure the tests read and compile its cache using this checkout. */
import { writeSkinnedFigure } from './skinned-figure-source.ts'
import { nativeCompiler } from '../../native/native-compiler.ts'
import { compileCache, sourceOf, TEST_SCENES } from '../../native/scene-caches.ts'
const scene = TEST_SCENES['skinned-figure']
nativeCompiler()
await writeSkinnedFigure(sourceOf(scene))
await compileCache(scene)
