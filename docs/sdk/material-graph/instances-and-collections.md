# Instances and parameter collections

```js
const brick = material.meshStandard({ graph: g }) // g names 'tint' and 'wear'
const red = material.instance(brick, { tint: [0.6, 0.1, 0.1, 1] }) // Unreal's Material Instance
red.graph.set('wear', 0.8) // its own value; any other is brick's
red.graph.unset('wear') // brick's again

const wind = material.parameterCollection('Wind', { strength: 0.5, direction: [1, 0, 0, 0] })
const sway = g.multiply(g.collectionParameter(wind, 'direction'), g.collectionParameter(wind, 'strength'))
wind.set('strength', 0.9) // every graph that reads it, at the next image
```

**An instance** (`material.instance(parent, values)`) reads every field of its parent where the
parent holds it, and wears an instance of the parent's graph: the same nodes, and parameter values
of its own written over the parent's. Its program is the parent's: no compile and no pipeline, and
a world that holds an instance writing nothing over its parent draws both as one material. A node
written to the parent, a value or a field the parent takes, is the instance's at the next image; a
graph the parent takes is the instance's, its values kept. An instance writes nothing but its
parameters: a field written to it (`roughness`, `transparent`…) or a node added to its graph is
refused (`INVALID_MATERIAL`) — the parent's to change, or a `clone()`, a material of its own. An
instance of an instance reads both. `instance.parent` is the parent; nothing of the parent holds an
instance no mesh of a world wears. A saved world stores an instance as a material of its own.

**A parameter collection** (`material.parameterCollection(name, values)`, Unreal's Material
Parameter Collection) holds numbers and vectors of two to four numbers, by name. A graph reads one
with `g.collectionParameter(collection, name)` — a scalar or a vector as the collection holds it —
and takes each write (`collection.set`) at the next image, as a parameter value: nothing compiles. A
graph reads a collection by its name, one made after the graph included; one collection a name at
once (`dispose` frees it). A collection read inside a function is read by the graphs that call it. A
copy of a graph (`clone`) keeps the values it was copied with. A write repaints the materials that
read the collection, once an image whatever the writes.
