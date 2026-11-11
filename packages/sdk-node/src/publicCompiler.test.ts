import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, chmod, rm, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { listNodes, prepare, prepareMany, createCompilationJob } from './index.mts'
import { COMPILER_LINE_LIMIT } from '../../sdk-core/src/runtime/compilerLines.ts'
import { ARGUMENTS_FILE_OPTION } from '../../sdk-core/src/contracts/compilerAbi.ts'
import type { BatchSummary, CompiledNodeList } from '../../sdk-core/src/contracts/compilerJob.ts'
import { manifest } from '../../../tests/fixtures/manifest/manifestBinary.ts'
import { writePagedManifest } from '../../../tests/fixtures/manifest/pagedManifest.ts'

/** A stand-in compiler that speaks the event protocol: events on stderr, a pointer on stdout,
 *  manifest on disk; its command line read as the compiler reads it, from the file the arguments
 *  file option names where it is handed one (`runCompilerWithFile`). */
async function fakeCompiler(root: string, body: string): Promise<string> {
  const executable = join(root, 'compiler')
  const expand = `if (process.argv[2] === ${JSON.stringify(ARGUMENTS_FILE_OPTION)}) process.argv = [...process.argv.slice(0, 2), ...JSON.parse(require('node:fs').readFileSync(process.argv[3], 'utf8'))];`
  await writeFile(executable, `#!/usr/bin/env node\n${expand}\n${body}`)
  await chmod(executable, 0o755)
  return executable
}
/** The cache the stand-in names, `k1` of both scopes: a paged manifest of seven triangles. */
async function writeCache(output: string) {
  const seven = { ...manifest(), selectedTriangles: 7, primitives: [] }
  for (const scope of ['slice', 'full'])
    await writePagedManifest(join(output, 'native', scope, 'k1'), seven)
}
const readyCompiler = `
const [input,output,scope]=process.argv.slice(2);
const path=require('node:path');
process.stderr.write(JSON.stringify({event:'accepted',job:'job'})+'\\n');
process.stderr.write(JSON.stringify({event:'progress',job:'job',phase:'import',completed:1,total:1})+'\\n');
process.stderr.write(JSON.stringify({event:'complete',job:'job'})+'\\n');
process.stdout.write(JSON.stringify({status:'ready',key:'k1',scope,url:'k1/clusters.json',pointer:path.join(output,'native',scope,'manifest.json'),cache:output})+'\\n');
`
test('prepare relays events, reads the pointer from stdout and the manifest from disk', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trillion3d-prepare-'))
  try {
    const executable = await fakeCompiler(root, readyCompiler)
    await writeCache(join(root, 'out'))
    const events: string[] = []
    const result = await prepare(join(root, 'in'), join(root, 'out'), 'slice', 1, {
      executable,
      resourceBaseUrl: '/assets/',
      onProgress: (event) => events.push(event.event),
    })
    assert.deepEqual(events, ['accepted', 'progress', 'complete'])
    assert.equal(result.status, 'ready')
    assert.equal(result.selectedTriangles, 7)
    assert.equal(result.url, 'k1/clusters.json')
    assert.equal(result.cache, join(root, 'out'))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
/** A node list as the compiler prints it: a group, an object whose settings read, and one whose own
 *  `extras` setting does not. */
const listed: CompiledNodeList = {
  status: 'ready',
  nodes: [
    {
      index: 0,
      name: 'Root',
      parent: null,
      mesh: false,
      meshName: null,
      materials: [],
      extras: null,
      settings: null,
      refusal: {
        code: 'INVALID_OPTIONS',
        message: 'nodes[0].extras.farField must be true or false',
      },
    },
    {
      index: 1,
      name: null,
      parent: 0,
      mesh: true,
      meshName: 'Chair',
      materials: ['Wood', null],
      extras: { kind: 'prop' },
      settings: {
        spatiallyLoaded: true,
        skinnedInstance: false,
        drawDistance: { min: 0, max: 50, perInstance: false },
        runtimeGrid: null,
        farField: false,
        hlodInclude: true,
        hlodInstance: true,
        hlod: 'near',
      },
    },
  ],
  roots: [0],
}
// Behaviour: a node list runs the compiler with the listing flag before the job's command line and
// the job's object settings, in a temporary cache it removes when none is named, and hands back the
// tree the compiler printed — each node's mesh, materials, `extras` and settings, or the refusal of
// its settings —; a refusal of the list rejects with its code.
test('listNodes asks the compiler for the tree and hands it back, its scratch cache removed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trillion3d-list-'))
  try {
    const listing = `
const [flag,input,cache]=process.argv.slice(2);
const fs=require('node:fs');
const settings=process.argv.find((a)=>a.startsWith('--object-settings='));
fs.writeFileSync(${JSON.stringify(join(root, 'seen'))}, JSON.stringify({flag,input,cache,settings,there:fs.existsSync(cache)}));
if (input.endsWith('bad')) { process.stdout.write(JSON.stringify({status:'error',code:'UNSUPPORTED_EXTENSION',message:'no'})+'\\n'); process.exit(2) }
process.stdout.write(${JSON.stringify(JSON.stringify(listed))}+'\\n');
`
    const executable = await fakeCompiler(root, listing)
    const objectSettings = { objects: [{ match: { material: 'Wood' }, hlodInstance: true }] }
    const tree = await listNodes(join(root, 'city.fbx'), undefined, { executable, objectSettings })
    assert.deepEqual(tree, listed)
    const seen = JSON.parse(await readFile(join(root, 'seen'), 'utf8'))
    assert.deepEqual(JSON.parse(seen.settings.slice('--object-settings='.length)), objectSettings)
    assert.equal(seen.flag, '--list-nodes')
    assert.equal(seen.input, join(root, 'city.fbx'))
    assert.ok(seen.there, 'the scratch cache exists while the compiler runs')
    await assert.rejects(readdir(seen.cache), /ENOENT/, 'and is removed after')
    await assert.rejects(
      listNodes(join(root, 'bad'), join(root, 'cache'), { executable }),
      (error: Error & { code?: string }) => error.code === 'UNSUPPORTED_EXTENSION',
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
test('compilation job progress always has a phase, including compiler lifecycle events', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trillion3d-job-progress-'))
  try {
    const executable = await fakeCompiler(root, readyCompiler)
    await writeCache(join(root, 'out'))
    const phases: string[] = []
    const job = await createCompilationJob('job', join(root, 'in'), join(root, 'out'), {
      executable,
      resourceBaseUrl: '/assets/',
      telemetry: (snapshot) => {
        if (snapshot.progress) phases.push(snapshot.progress.phase)
      },
    })
    await job.promise
    assert.deepEqual(phases, ['accepted', 'import', 'complete', 'complete'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
test('prepare reports the compiler error code instead of a generic exit code', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trillion3d-error-'))
  try {
    const executable = await fakeCompiler(
      root,
      `process.stderr.write(JSON.stringify({event:'error',status:'error',job:'job',code:'IMPORT_EMPTY',message:'x'})+'\\n');process.stdout.write(JSON.stringify({status:'error',code:'IMPORT_EMPTY',message:'x'})+'\\n');process.exit(2);`,
    )
    await assert.rejects(
      prepare(join(root, 'in'), join(root, 'out'), 'slice', 1, {
        executable,
        resourceBaseUrl: '/assets/',
      }),
      (error) => String(error).includes('IMPORT_EMPTY'),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
test('prepare rejects a compiler line that never ends', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trillion3d-line-'))
  try {
    const executable = await fakeCompiler(
      root,
      `process.stderr.write('x'.repeat(${COMPILER_LINE_LIMIT}+1));`,
    )
    await assert.rejects(
      prepare(join(root, 'in'), join(root, 'out'), 'slice', 1, {
        executable,
        resourceBaseUrl: '/assets/',
      }),
      (error) => String(error).includes('COMPILER_LINE_LIMIT'),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
test('prepare writes a cancel line on stdin when the signal aborts, then kills after the grace period', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trillion3d-cancel-'))
  try {
    const seen = join(root, 'stdin.txt')
    const executable = await fakeCompiler(
      root,
      `process.stdin.on('data',d=>{require('node:fs').writeFileSync(${JSON.stringify(seen)},String(d));process.stderr.write(JSON.stringify({event:'cancelled',status:'error',job:'job',code:'CANCELLED'})+'\\n');process.exit(2);});process.stderr.write(JSON.stringify({event:'accepted',job:'job'})+'\\n');setTimeout(()=>{},60000);`,
    )
    const controller = new AbortController()
    const promise = prepare(join(root, 'in'), join(root, 'out'), 'slice', 1, {
      executable,
      resourceBaseUrl: '/assets/',
      signal: controller.signal,
      onProgress: (event) => {
        if (event.event === 'accepted') controller.abort()
      },
    })
    await assert.rejects(promise, (error) => String(error).includes('CANCELLED'))
    assert.equal((await readFile(seen, 'utf8')).trim(), '{"cancel":"*"}')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
test('prepareMany hands the compiler one batch file and returns its summary', async () => {
  const root = await mkdtemp(join(tmpdir(), 'trillion3d-batch-'))
  try {
    const executable = await fakeCompiler(
      root,
      `
const fs=require('node:fs');const [flag,file]=process.argv.slice(2);
const spec=JSON.parse(fs.readFileSync(file,'utf8'));
for(const job of spec.jobs)process.stderr.write(JSON.stringify({event:'queued',job:job.id})+'\\n');
process.stdout.write(JSON.stringify({status:'ready',completed:spec.jobs.length,failed:0,cancelled:0,workers:spec.workers,jobs:spec.jobs.map(j=>({job:j.id,status:'ready',pointer:{key:'k'}}))})+'\\n');`,
    )
    const events: string[] = []
    const summary = await prepareMany(
      [
        { id: 'a', source: 's', cache: 'c', resourceBaseUrl: '/a/' },
        { id: 'b', source: 's', cache: 'c', resourceBaseUrl: '/b/' },
      ],
      { executable, workers: 2, onEvent: (event) => events.push(event.job) },
    )
    assert.deepEqual(events, ['a', 'b'])
    assert.equal(summary.status, 'ready')
    // The compiler's `workers` count is relayed straight through; `BatchSummary` does not declare
    // it, since callers of the typed API never need to read it back.
    assert.equal((summary as BatchSummary & { workers: number }).workers, 2)
    assert.equal(summary.jobs.length, 2)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
