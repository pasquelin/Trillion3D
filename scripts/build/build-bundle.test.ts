import test from 'node:test'
import assert from 'node:assert/strict'
import { stripShaderComments } from './build-bundle.ts'
import { ENGINE_SHADERS } from '../../packages/sdk-browser/src/gpu/core/engineShaders.fixture.ts'
import { withoutComments } from '../../packages/math/src/wgsl/comments.fixture.ts'

test("a shader's comment lines leave the bundle, every line and all its code in place", () => {
  const source = [
    'const a=`fn f()->f32{',
    ' // the shader compiler never reads this',
    ' return 1.0;',
    '/* a block\n // gone with the block that holds it */',
    '  // kept: ${x} is code',
    ' // kept: \\n may be a line break',
    '// kept: it ends at the backtick`;const b=`',
    '// @license kept',
    '`;',
    '//# sourceMappingURL=a.js.map',
    '',
  ].join('\n')
  assert.equal(
    stripShaderComments(source),
    source
      .replace(' // the shader compiler never reads this', '')
      .replace('/* a block\n // gone with the block that holds it */', '\n'),
  )
})

test("a shader's block comments that fill their lines leave the bundle; one that shares a line with code, nests another or names a licence stays", () => {
  const kept = [
    '/* shares its line */ let a=1.0;',
    '/* nests /* another */ */',
    '/** @license kept */',
    '/*! kept */',
    '/* ${x} is code */',
    '/* ends at the backtick */`;const c=`',
    '/* closes */ let b=2.0; /* and opens again */',
  ]
  const gone = ['/** a doc comment, \\`name\\` quoted,\n *  on two lines */', '  /* one */  ']
  const source = ['const s=`fn f(){', ...kept, ...gone, '}`;', ''].join('\n')
  const stripped = stripShaderComments(source)
  assert.equal(stripped.split('\n').length, source.split('\n').length, 'every line in its place')
  for (const line of kept) assert.ok(stripped.includes(line), line)
  for (const block of gone) assert.ok(!stripped.includes(block), block)
})

/** `text` as the bundle writes it in a template literal, and back. */
const asTemplate = (text: string) =>
  `const s=\`${text.replace(/[\\`]/g, '\\$&').replace(/\$\{/g, '\\${')}\`;\n`
const fromTemplate = (source: string) =>
  source.slice(source.indexOf('`') + 1, source.lastIndexOf('`')).replace(/\\([\\`$])/g, '$1')

/** The code of `text`: its words and signs, comments and spacing aside. */
const codeOf = (text: string) => withoutComments(text).split(/\s+/).filter(Boolean)

test("every shader the engine compiles keeps its code, word for word, once the bundle's comments are stripped", () => {
  let before = 0,
    after = 0
  for (const [name, text] of Object.entries(ENGINE_SHADERS)) {
    const stripped = fromTemplate(stripShaderComments(asTemplate(text)))
    assert.deepEqual(codeOf(stripped), codeOf(text), name)
    before += text.length
    after += stripped.length
  }
  assert.ok(after < before * 0.95, `the comments are stripped: ${before} to ${after} characters`)
})
