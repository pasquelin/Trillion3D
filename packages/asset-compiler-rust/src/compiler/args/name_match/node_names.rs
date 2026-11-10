//! What a published node is named by: its rank, its name, its mesh's, its primitives' materials
//! and its `extras`, as a job's matches read them.
use super::*;

/// What published node `node` of `g` is named by: its rank, its name, its mesh's, its primitives'
/// materials — one a primitive, in order, each its rank and its name if it has one, none for a
/// primitive that wears none —, and its `extras`.
pub struct NodeNames<'a> {
    pub index: usize,
    pub node: Option<&'a str>,
    pub mesh: Option<&'a str>,
    pub materials: Vec<Option<(usize, Option<&'a str>)>>,
    pub extras: Option<&'a Value>,
}

/// The name an entry of the glTF carries, if any.
pub(crate) fn name_of(v: Option<&Value>) -> Option<&str> {
    v.and_then(|v| v.get("name")).and_then(Value::as_str)
}

impl<'a> NodeNames<'a> {
    /// The names of published node `node` of `g`.
    pub fn of(g: &'a Value, node: usize) -> Self {
        let at = |list: &str, rank: usize| g.get(list).and_then(|items| items.get(rank));
        let entry = at("nodes", node);
        // A rank read as the machine's width, never cut to it: 2³² names no mesh nor material in
        // the browser's 32-bit module either.
        let mesh = entry
            .and_then(|n| n.get("mesh"))
            .and_then(as_usize)
            .and_then(|m| at("meshes", m));
        let materials = mesh
            .and_then(|m| m.get("primitives"))
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .map(|p| p.get("material").and_then(as_usize))
            .map(|m| m.map(|m| (m, name_of(at("materials", m)))))
            .collect();
        Self {
            index: node,
            node: name_of(entry),
            mesh: name_of(mesh),
            materials,
            extras: entry.and_then(|n| n.get("extras")),
        }
    }
}
