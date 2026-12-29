// A deformed mesh seen in a reflection (#1867), over a smooth metal floor (`deformedReflectionPage.ts`): tiles a water surface carries
// (`Mesh.waves`), and a post skinned by two joints and swollen by one morph target. The GPU deformation stage moves what the rasters
// draw, and the rays that meet the mesh move its triangles by the same pose (`stTrianglePoints`), its nodes grown by the pose's reach.
// The reflection target must be that of the rigid twin, made on the CPU where the deformation puts each vertex, and not that of the
// subject at rest:
// - at least `PASS_RATE` of the grid pixels where the twin or the rest shows something match the twin within the family's
//   tolerance (`twinCompare.ts`);
// - on the pixels where the twin and the rest differ (at least `TELLING`), at least `PASS_RATE` match the twin and at most
//   `REST_RATE` the rest: the pose is seen, not the rest.
// Mutants, each red (to be run once on a GPU): the waves left out of a ray's triangles (`stWavedPoint` answering `p`: the rest's
// reflection); a waved placement's nodes not grown by the waves (`stNodeReach` answering 0 where the tree does not deform: crests
// past their boxes missed).
//
//   node bench/dawn/proofs.ts tests/gpu/reflections/deformed-reflection.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { ReflectedKind, Subject } from './deformedReflectionPage.ts'
import { againstTwin } from './twinCompare.ts'

const PASS_RATE = 0.95
const REST_RATE = 0.2
/** The fewest grid pixels that tell the deformed subject from the subject at rest. */
const TELLING = 30

/** The reflection of `subject` in `kind`, read once its world held. */
async function read(subject: Subject, kind: ReflectedKind) {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'deformedReflectionPage.ts'),
    'deformedReflection',
  )) as typeof import('./deformedReflectionPage.ts')
  const result = await runOnDawn(page.run, { subject, kind, limit: 600 })
  assert.equal(result.error, undefined, result.error)
  assert.deepEqual(result.errors, [])
  assert.deepEqual(
    result.worldErrors,
    [],
    `${subject}, ${kind}: the world's own device raised no error`,
  )
  const { width = 0, height = 0, samples = [], holds: [hold = [0, false]] = [] } = result
  assert.ok(
    hold[1],
    `${subject}, ${kind}: the world held after ${hold[0]} frames, drawn for ${hold[2]}`,
  )
  return { width, height, samples, hold }
}

const SUBJECTS: Record<Subject, string> = {
  tiles: 'the waves a surface carries tiles by are seen in a reflection where they put the tiles',
  post: 'a skinned and morphed post is seen in a reflection where its pose puts it',
}

for (const [subject, name] of Object.entries(SUBJECTS) as [Subject, string][])
  test(name, { timeout: 600_000 }, async () => {
    const deformed = await read(subject, 'deformed'),
      twin = await read(subject, 'twin'),
      rest = await read(subject, 'rest')
    for (const other of [twin, rest])
      assert.deepEqual(
        [other.width, other.height],
        [deformed.width, deformed.height],
        'one reflection target size',
      )
    const verdict = againstTwin(deformed.samples, twin.samples, rest.samples)
    console.log(
      JSON.stringify({ subject, ...verdict, holds: [deformed.hold, twin.hold, rest.hold] }),
    )
    assert.ok(
      verdict.litRate >= PASS_RATE,
      `${verdict.litRate} of ${verdict.lit} lit pixels match the twin`,
    )
    assert.ok(
      verdict.telling >= TELLING,
      `${verdict.telling} pixels tell the deformed subject from the rest`,
    )
    assert.ok(verdict.twinRate >= PASS_RATE, `${verdict.twinRate} of them match the twin`)
    assert.ok(verdict.restRate <= REST_RATE, `${verdict.restRate} of them match the rest`)
  })
