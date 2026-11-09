# Material functions

```js
import { material } from 'trillion3d'

const tint = material.function('Tint') // Unreal's Material Function: a named sub-graph
const color = tint.functionInput('color', { type: 'f3', value: [1, 1, 1] }) // typed, a preview value
const amount = tint.functionInput('amount', { type: 'f1', value: [0.5], usePreviewValueAsDefault: true })
tint.output('result', tint.lerp(color, tint.constant(1, 0.5, 0.2), amount)) // named, in order

const g = material.graph('surface')
const { result } = g.call(tint, { color: g.channel(g.textureSample(albedo), 'rgb') })
g.output('baseColor', result)
```

A function's nodes are those of a graph — calls of other functions among them, never of itself. It
has no domain: its nodes are compiled in the domain of the graph that calls it, as written in place
of the call, one program. `g.call(fn, inputs)` adds one `call` node, its inputs the function's wired
by name, and returns the wire of each output by name; the graph holds the function under its name
(`g.functions`), one function a name. A write to a function — a node, an input, an output — is a
change of the program of every graph that calls it.

An input reads, cast to its type (`'f1'` to `'f4'`, `'texture'`): what the call wires to it — a
scalar is repeated, a wider vector is cut, a narrower one refused —; where the call wires nothing,
its preview (`preview`, a wire in the function, else `value`) if `usePreviewValueAsDefault`, and
otherwise the call is refused once the input is reached (`Missing function input 'name'`, naming the
call node). A texture input needs a wire. An error inside a function names the call node, and
`material.check` lists each refusal inside a called function under its call node;
`material.cost` counts a function's operations in each graph that calls it, as written in place.

`toJSON` saves a graph with its functions, by name; `fromJSON` reads them back; `clone` copies them.
`material.function(name)` makes an empty one; `MaterialFunction.fromJSON(data)` reads one saved.
