// The particle emitter's schema (`trillion3d/llm`, `PARTICLE_EMITTER_SCHEMA`) and its declarations
// (`ParticleEmitterSpec` and its modules) say the same: every field is in the schema, every module's
// field in its object's, and each default the schema gives is the `@defaultValue` its declaration
// says — read from the declarations as the editor's schema reads them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import ts from 'typescript'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { PARTICLE_EMITTER_SCHEMA } from '../../packages/sdk-core/src/llm/particleEmitterSchema.ts'
import type { JsonSchemaProperty } from '../../packages/sdk-core/src/llm/types.ts'

const FILES = ['emitter.ts', 'particleModules.ts', 'particles.ts'].map((name) =>
  join(REPOSITORY_ROOT, 'packages/sdk-core/src/modules/particles', name),
)

const program = ts.createProgram(FILES, {
  allowImportingTsExtensions: true,
  noEmit: true,
  skipLibCheck: true,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
})
const checker = program.getTypeChecker()

/** The interface `name` of the particles' declarations. */
function declared(name: string) {
  let found: ts.InterfaceDeclaration | undefined
  for (const file of FILES) {
    const visit = (node: ts.Node) => {
      if (ts.isInterfaceDeclaration(node) && node.name.text === name) found = node
      else ts.forEachChild(node, visit)
    }
    visit(program.getSourceFile(file)!)
  }
  return checker.getTypeAtLocation(found!.name)
}

/** Each field of `type` and its `@defaultValue` text, '' where it has none. */
const fieldsOf = (type: ts.Type) =>
  Object.fromEntries(
    type.getProperties().map((symbol) => {
      const tag = symbol.getJsDocTags(checker).find((t) => t.name === 'defaultValue')
      return [symbol.name, ts.displayPartsToString(tag?.text).trim()]
    }),
  )

/** Whether a schema default and a declaration's `@defaultValue` text say the same value. */
const same = (value: JsonSchemaProperty['default'], text: string) =>
  JSON.stringify(value) === JSON.stringify(JSON.parse(text.replace(/'/g, '"')))

/** Each field of `name` against `schema`'s fields: named there, with the default it declares. */
function holds(name: string, schema: Record<string, JsonSchemaProperty>, skip: string[] = []) {
  for (const [field, text] of Object.entries(fieldsOf(declared(name)))) {
    if (skip.includes(field)) continue
    const property = schema[field]
    assert.ok(property, `${name}.${field} is in the schema`)
    assert.ok(property.description.length > 10, `${name}.${field} says what it means`)
    if (text)
      assert.ok(same(property.default, text), `${name}.${field}: ${text} vs ${property.default}`)
    else assert.equal(property.default, undefined, `${name}.${field} declares no default`)
  }
}

test('the schema names every field of an emitter, each default the one its declaration says', () => {
  const fields = PARTICLE_EMITTER_SCHEMA.properties
  holds('ParticleEmitterSpec', fields)
  const nested = (field: string) => fields[field].properties!
  holds('ParticleWind', nested('wind'))
  holds('ParticleCurlNoise', nested('curlNoise'))
  holds('ParticleAttractor', nested('attractor'))
  holds('ParticleVortex', nested('vortex'))
  holds('ParticleKillVolume', nested('killVolume'))
  holds('ParticleCulling', nested('cull'))
  holds('ParticleQualityShare', nested('qualityShare'))
  holds('ParticleCollision', nested('collision'))
  holds('ParticleFlipbook', nested('flipbook'))
  holds('ParticleRibbon', nested('ribbon'))
  holds('ParticleMeshDraw', nested('mesh'))
  for (const shape of ['Point', 'Box', 'Sphere', 'Cylinder', 'Disc', 'Mesh'])
    holds(`Particle${shape}Shape`, nested('shape'), ['kind'])
  holds('ParticleKey', fields.sizeOverLife.items!.properties!)
  holds('ParticleColorKey', fields.colorOverLife.items!.properties!)
  // And nothing the declarations do not hold.
  assert.deepEqual(
    Object.keys(fields).sort(),
    Object.keys(fieldsOf(declared('ParticleEmitterSpec'))).sort(),
  )
})
