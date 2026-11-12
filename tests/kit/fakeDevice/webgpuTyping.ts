// WebGPU's typing as the kit's tables write it (`webgpuShapes.ts`), held to `@webgpu/types` by the
// compiler: a member missing or one WebGPU does not declare, a dictionary taken as kept or the
// reverse, a call given another's shapes are compile errors (the witnesses of
// `takenArgs.test.ts`). An overloaded method is read by its last overload.

/** What a device does with a value that is no dictionary: keeps it (`KEPT`: a GPU object, an
 *  image, a scalar; a sequence of them copied), copies the sequence of numbers it is given
 *  (`LIST`), reads the window it is told of a write's bytes (`BYTES`), copies a record of scalars
 *  (`RECORD`). */
export const KEPT = '-',
  LIST = 'list',
  BYTES = 'bytes',
  RECORD = 'record'

/** What a value of type `V` holds: itself, or the items of the sequence it is, read through. */
type Items<V> = V extends string ? V : V extends Iterable<infer I> ? Items<NonNullable<I>> : V
/** What a device keeps by identity: WebGPU's objects and the platform's images. */
type GpuObject = { readonly __brand: string } | GPUCopyExternalImageSource
/** A write's bytes, as WebGPU types them. */
type Bytes = GPUAllowSharedBufferSource
/** The dictionaries among the types `U`: objects that are no GPU object, bytes or record. */
type DictionaryIn<U> = U extends object
  ? U extends GpuObject | Bytes
    ? never
    : string extends keyof U
      ? never
      : U
  : never
/** The records among the types `U`: objects keyed by any string. */
type RecordIn<U> = U extends object ? (string extends keyof U ? U : never) : never
/** The members a value of type `T` always holds. */
type RequiredKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? never : K }[keyof T]
/** The members any of the types `U` holds. */
type KeysOfAny<U> = U extends unknown ? keyof U : never

/** How a device takes a value of type `V`, or each item of it: the `Table` of its dictionary, a
 *  `Union` where it is a GPU object or that dictionary, or `RECORD`, `LIST`, `BYTES`, `KEPT`. */
type Shape<V> = [DictionaryIn<Items<V>>] extends [never]
  ? [RecordIn<Items<V>>] extends [never]
    ? [V] extends [Iterable<number>]
      ? typeof LIST
      : [V] extends [Bytes]
        ? typeof BYTES
        : typeof KEPT
    : typeof RECORD
  : [Extract<Items<V>, GpuObject>] extends [never]
    ? Table<DictionaryIn<Items<V>>>
    : Union<DictionaryIn<Items<V>>, Extract<Items<V>, GpuObject>>
/** A dictionary's table: each member `@webgpu/types` declares of `T`, its parents' included (one
 *  typed `undefined` alone is none), with the shape of its type — none for bytes, which the kit
 *  copies at no member. */
export type Table<T> = {
  readonly [
    M in keyof Required<T> as [NonNullable<Required<T>[M]>] extends [never] ? never : M
  ]: Exclude<Shape<NonNullable<Required<T>[M]>>, typeof BYTES>
}
/** GPU objects `O` and one dictionary `T`: a value holding `has`, a member the dictionary always
 *  holds and no object does, is the dictionary. */
type Union<T, O> = [table: Table<T>, has: Exclude<RequiredKeys<T>, KeysOfAny<O>> & string]

type Shapes<P> = { readonly [I in keyof P]: Shape<NonNullable<P[I]>> }
/** The shape of each argument of the method type `F`, every position named. */
type Args<F> = F extends (...args: infer P) => unknown ? Shapes<Required<P>> : never
/** Calls of `T`, each with the shape of each of its arguments. */
export type Calls<T> = { readonly [N in keyof T]?: Args<T[N]> }
/** The calls of `T` whose every argument a device keeps. */
type KeptCall<T> = {
  [N in keyof T]: T[N] extends (...args: never[]) => unknown
    ? Args<T[N]> extends readonly (typeof KEPT)[]
      ? N
      : never
    : never
}[keyof T]
/** Calls of `T` a device keeps every argument of, each with no shape. */
export const kept = <T>(...names: KeptCall<T>[]) =>
  Object.fromEntries(names.map((name) => [name, []]))
