// A job reaches the native compiler in a file, never on its command line (`runCompilerWithFile`):
// its options grow with what they name — each material graph's translation carries its WGSL —
// past what a system lets a command line hold (32,767 characters on Windows), which a job of a few
// graph materials would pass. A stub compiler keeps what it was handed, then refuses the job.
import test from 'node:test'
import assert from 'node:assert/strict'
import { access, chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ARGUMENTS_FILE_OPTION } from '../../../sdk-core/src/contracts/compilerAbi.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { listNodes, prepare, prepareMany } from '../index.mts'

/** The most characters a command line holds on Windows, whole. */
const WINDOWS_COMMAND_LINE = 32_767

/** A job's materials: sixteen drawn by a graph each. */
function materials() {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output('roughness', g.constant(0.5))
  const graph = { graph: g.toJSON() }
  return Object.fromEntries(
    Array.from({ length: 16 }, (_, k) => [`Materials/M${k}.mtlx`, { graph }]),
  )
}

/** What the stub compiler `run` started was handed: its arguments' count, its first, and the file
 *  its second names, as JSON; and that file's path. */
async function handed(seen: string, run: () => Promise<unknown>) {
  await assert.rejects(run())
  const [count, flag, file] = (await readFile(`${seen}.argv`, 'utf8')).trim().split('\n')
  const document: unknown = JSON.parse(await readFile(`${seen}.json`, 'utf8'))
  return { count, flag, file, document }
}

test(
  'a job whose options pass what a command line holds reaches the compiler in a file, removed after',
  { skip: process.platform === 'win32' && 'the stub compiler is a shell script' },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'trillion3d-arguments-'))
    try {
      const stub = join(directory, 'compiler.sh')
      const seen = join(directory, 'seen')
      const refusal = '{"status":"error","code":"INVALID_ARGS","message":"stub"}'
      await writeFile(
        stub,
        `#!/bin/sh\nprintf '%s\\n' "$#" "$1" "$2" > "${seen}.argv"\ncp "$2" "${seen}.json"\necho '${refusal}'\nexit 2\n`,
      )
      await chmod(stub, 0o755)
      const executable = stub
      // A compile: its graphs translated, its arguments past a command line.
      const prepared = await handed(seen, () =>
        prepare('in.gltf', join(directory, 'out'), 'slice', 1, {
          executable,
          resourceBaseUrl: '/assets/',
          materials: materials(),
        }),
      )
      assert.deepEqual([prepared.count, prepared.flag], ['2', ARGUMENTS_FILE_OPTION])
      const args = prepared.document as string[]
      assert.ok(args.join(' ').length > WINDOWS_COMMAND_LINE, 'the job passes a command line')
      assert.ok(args.some((arg) => arg.startsWith('--materials=') && arg.includes('"drawn"')))
      await assert.rejects(access(prepared.file), 'the file is removed once the compiler answered')
      // A batch: each job's graphs translated, in the jobs' file.
      const job = { source: 'in.gltf', cache: join(directory, 'out'), resourceBaseUrl: '/a/' }
      const batch = await handed(seen, () =>
        prepareMany([{ ...job, materials: materials() }], { executable }),
      )
      assert.deepEqual([batch.count, batch.flag], ['2', '--jobs'])
      assert.ok(JSON.stringify(batch.document).includes('"drawn"'), 'its graphs translated')
      await assert.rejects(access(batch.file), 'the batch file is removed')
      // A node list: in a file too, its materials drawn by no graph, as it bakes nothing.
      const listed = await handed(seen, () =>
        listNodes('in.gltf', join(directory, 'nodes'), { executable, materials: materials() }),
      )
      assert.deepEqual([listed.count, listed.flag], ['2', ARGUMENTS_FILE_OPTION])
      const named = (listed.document as string[]).find((arg) => arg.startsWith('--materials='))
      assert.ok(named && !named.includes('graph'), named)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  },
)
