import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FIT_RAGDOLL_OPTION, LIST_NODES_OPTION } from '../contracts/compilerAbi.ts'
import { fitRagdollFlag, listArguments, readyAnswer, type CompilerErrorOf } from './compilerRun.ts'

/** The errors of these tests: the code and the detail, as a host makes them. */
const error: CompilerErrorOf = (code, detail) => new Error(`${code}: ${detail ?? ''}`)

test('an answer is returned when ready, else refused with the code and message it carries', () => {
  const listed = { status: 'ready' as const, nodes: [], roots: [] }
  assert.equal(readyAnswer(listed, error), listed)
  assert.throws(
    () => readyAnswer({ status: 'error', code: 'UNSUPPORTED_EXTENSION', message: 'no' }, error),
    /^Error: UNSUPPORTED_EXTENSION: no$/,
  )
  assert.throws(() => readyAnswer({ status: 'error' }, error), /^Error: COMPILER_NOT_READY/)
})

test("a node list's command line is its compile's after the flag, with or without a resource base", () => {
  const job = {
    source: 'city.fbx',
    cache: 'cache',
    scope: 'full' as const,
    budget: 10,
    ramBudgetMb: 64,
  }
  const listed = listArguments(job, {}, error)
  assert.equal(listed[0], LIST_NODES_OPTION)
  assert.deepEqual(listed.slice(1, 4), ['city.fbx', 'cache', 'full'])
  assert.ok(listed.includes('./'), String(listed))
  assert.ok(listArguments(job, { resourceBaseUrl: '/assets/' }, error).includes('/assets/'))
  // A ragdoll's fit reads the source as the list does, its flag first, its forced bones in it.
  const fit = listArguments(job, { ragdoll: { mass: 60 } }, error, fitRagdollFlag([12, 3]))
  assert.deepEqual(fit.slice(0, 2), [`${FIT_RAGDOLL_OPTION}=[12,3]`, 'city.fbx'])
  assert.ok(fit.includes('--ragdoll={"mass":60}'), String(fit))
  assert.equal(fitRagdollFlag([]), '--fit-ragdoll', 'none forced: the flag alone')
})
