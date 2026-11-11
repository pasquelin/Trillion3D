/**
 * The class of each type whose fields are taken by name (`FIELD_KINDS`), one for each type the
 * printed table names and no other: what a write by name tells its target's type by
 * (`fieldsCode.ts`), and the effect passes among them, which the LLM kit's table and the tests
 * make. The fields family's alone.
 */
import { EffectPass } from '../effect/chain.ts'
import { Bloom } from '../effect/bloom.ts'
import { DepthOfField } from '../effect/depthOfField.ts'
import { MotionBlur } from '../effect/motionBlur.ts'
import { Outline } from '../effect/outline.ts'
import { Light } from '../light/light.ts'
import { Material } from '../material/material.ts'
import { Mesh } from '../object/mesh.ts'
import type { FieldOwner, FieldOwners, PassOwner } from './fieldTypes.ts'

/** Each type's class, by the type: a type the table names and no class here fails to compile. */
export const FIELD_OWNER_CLASSES = {
  Material,
  Light,
  Mesh,
  Bloom,
  DepthOfField,
  MotionBlur,
  Outline,
} satisfies { readonly [K in FieldOwner]: abstract new (...args: never[]) => FieldOwners[K] }

/** The effect passes among the types, each by its type with the pass it makes of no option. */
export const fieldPasses = () =>
  Object.fromEntries(
    Object.entries(FIELD_OWNER_CLASSES).flatMap(([type, made]) =>
      made.prototype instanceof EffectPass
        ? [[type, () => new (made as unknown as new () => EffectPass)()]]
        : [],
    ),
  ) as { readonly [K in PassOwner]: () => FieldOwners[K] }
