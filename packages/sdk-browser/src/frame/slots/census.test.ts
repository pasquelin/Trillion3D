// THE FRAME CENSUS, pinned on the code before any pass moves into a module (`census.fixture.ts`): whole
// sessions of the lit quad in each shape a pass slot must keep (T1), the ambient occlusion's own passes
// (T1b), the lit and blend programs of the contract keys (T2) and whether the occlusion draws under each
// combination of what decides it (T4's oracle), each as its digest against the golden beside this file.
// A run with CENSUS_RECORD=1 writes the golden instead, and the untracked detail beside it that names
// the facts behind a digest that moved. Each session is run twice and the second recorded: what the
// process loads once (a code family, the kit's tables) has arrived by then, whichever ran before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CENSUS_RECORDING, assertCensus, recordedRuns } from './census.fixture.ts'
import { SCENE_SHAPES } from './censusShapes.fixture.ts'
import { censusScene, commandsOf } from './censusScene.fixture.ts'
import { OCCLUSION_METHODS, occlusionCensus, occlusionOracle } from './censusOcclusion.fixture.ts'
import { PROGRAM_KEYS, blendPrograms, opaquePrograms } from './censusPrograms.fixture.ts'

/** A whole session, run twice: the bound of a census's test. */
const SCENE_TIMEOUT = 600_000

for (const [name, shape] of Object.entries(SCENE_SHAPES))
  test(`the frame census of ${name} holds`, { timeout: SCENE_TIMEOUT }, async () => {
    await censusScene(shape)
    const census = await censusScene(shape)
    assertCensus('scenes', name, census)
    // The census sees what it pins: the occlusion's passes where it draws, none where it does not.
    const done = [...commandsOf(census), ...census.frames.flatMap((frame) => frame.draws)].join(
      '\n',
    )
    for (const reached of shape.reaches ?? [])
      assert.match(done, reached, `${name}: no command nor draw of the frames matches ${reached}`)
    for (const lacked of shape.lacks ?? [])
      assert.doesNotMatch(done, lacked, `${name}: a frame draws ${lacked}`)
  })

for (const [method, options] of Object.entries(OCCLUSION_METHODS))
  test(`the census of the ambient occlusion's own passes, ${method}, holds`, async () => {
    assertCensus('occlusion', method, await occlusionCensus(options))
  })

for (const [key, contract] of Object.entries(PROGRAM_KEYS))
  test(`the lit and blend programs of the ${key} key hold`, async () => {
    assertCensus('programs', `${key} opaque`, await opaquePrograms(contract, false))
    assertCensus('programs', `${key} opaque with the bounce`, await opaquePrograms(contract, true))
    assertCensus('programs', `${key} blend`, await blendPrograms(contract))
  })

test('whether the ambient occlusion draws under each combination of what decides it holds', async () => {
  assertCensus('occlusionOracle', 'combinations', { combinations: await occlusionOracle() })
})

/** Every run the tests above check, as the golden names them (`recordedRuns`). */
const RUNS = [
  ...Object.keys(SCENE_SHAPES).map((name) => `scenes: ${name}`),
  ...Object.keys(OCCLUSION_METHODS).map((method) => `occlusion: ${method}`),
  ...Object.keys(PROGRAM_KEYS).flatMap((key) =>
    [`${key} opaque`, `${key} opaque with the bounce`, `${key} blend`].map(
      (name) => `programs: ${name}`,
    ),
  ),
  'occlusionOracle: combinations',
].sort()

test(
  'the golden holds every run the census makes, and no other',
  { skip: CENSUS_RECORDING },
  () => {
    assert.deepEqual(recordedRuns(), RUNS)
  },
)
