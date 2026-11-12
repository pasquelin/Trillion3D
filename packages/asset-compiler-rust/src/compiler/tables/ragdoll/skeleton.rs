//! The one skeleton the ragdoll is fitted to, chosen before any vertex is read. The joints of the
//! published skins make trees, each joint under the nearest joint above it; the tree whose skinned
//! meshes hold the most vertices is fitted — of trees holding as many, the first by depth, then by
//! node —, as Unreal fits the one reference skeleton of a skeletal mesh. Each published skinned
//! mesh is read once by each skin bending it, however many nodes place it: a crowd of one model,
//! by one skin or each copy by a skeleton of its own, costs one model's vertices.
use super::*;
use crate::compiler::source::nodes::node_parents;
use crate::support::json::as_usize;
use std::cmp::Reverse;

/// A published skinned mesh: its mesh and the skin bending it, by rank.
pub(super) type Pair = (usize, usize);

/// The skeleton fitted: its joints' nodes, parents first — by depth, then by node —, each joint's
/// parent joint, by its rank, always before it, and the published skinned meshes bending it.
pub(super) struct Skeleton {
    pub nodes: Vec<usize>,
    pub parents: Vec<Option<usize>>,
    pub pairs: Vec<Pair>,
    /// Each joint's rank, by its node.
    pub rank: BTreeMap<usize, usize>,
    /// Each node's parent node, by node, read once for the skeleton and its frames (`frames.rs`).
    pub above: Vec<Option<usize>>,
}

/// The pairs the nodes `nodes` publish (`mesh_map`) with a skin, each once.
pub(super) fn published(nodes: &[Value], mesh_map: &BTreeMap<usize, usize>) -> BTreeSet<Pair> {
    (nodes.iter())
        .filter_map(|node| {
            let mesh = node.get("mesh").and_then(as_usize)?;
            let skin = node.get("skin").and_then(as_usize)?;
            mesh_map.contains_key(&mesh).then_some((mesh, skin))
        })
        .collect()
}

/// The vertices of mesh `mesh`, as its primitives' `POSITION` accessors count them.
fn vertices(g: &Value, mesh: usize) -> Result<usize> {
    let mut count = 0usize;
    for primitive in values(item(values(g, "meshes")?, mesh, "mesh")?, "primitives")? {
        if let Some(position) = primitive["attributes"].get("POSITION") {
            let at = required_index(Some(position), "POSITION")?;
            let accessor = item(values(g, "accessors")?, at, "accessor")?;
            let counted = required_index(accessor.get("count"), "accessor.count")?;
            count = count.saturating_add(counted);
        }
    }
    Ok(count)
}

/// The skeleton the published `pairs` bend, `joints` giving each of their skins' joints by node:
/// the tree holding the most vertices, every other tree left unread.
pub(super) fn choose(
    g: &Value,
    joints: &BTreeMap<usize, Vec<usize>>,
    pairs: &BTreeSet<Pair>,
) -> Result<Skeleton> {
    let parent_of = node_parents(values(g, "nodes")?)?;
    let above = |node: usize| std::iter::successors(parent_of[node], |&at| parent_of[at]);
    let depth = |node: usize| above(node).count();
    let all: BTreeSet<usize> = joints.values().flatten().copied().collect();
    // Each joint's tree: the highest joint at or above it.
    let top: BTreeMap<usize, usize> = (all.iter())
        .map(|&joint| {
            let highest = above(joint).filter(|at| all.contains(at)).last();
            (joint, highest.unwrap_or(joint))
        })
        .collect();
    let mut held = BTreeMap::<usize, usize>::new();
    for &(mesh, skin) in pairs {
        let count = vertices(g, mesh)?;
        let trees: BTreeSet<usize> = joints[&skin].iter().map(|joint| top[joint]).collect();
        for tree in trees {
            let total = held.entry(tree).or_default();
            *total = total.saturating_add(count);
        }
    }
    let tree = (held.iter())
        .max_by_key(|&(&tree, &count)| (count, Reverse((depth(tree), tree))))
        .map(|(&tree, _)| tree);
    let in_tree = |joint: &usize| Some(top[joint]) == tree;
    let mut nodes: Vec<usize> = all.iter().copied().filter(in_tree).collect();
    nodes.sort_by_key(|&node| (depth(node), node));
    let rank: BTreeMap<usize, usize> = (nodes.iter().enumerate()).map(|(k, &n)| (n, k)).collect();
    let parents = (nodes.iter())
        .map(|&node| above(node).find_map(|at| rank.get(&at).copied()))
        .collect();
    let pairs = (pairs.iter().copied())
        .filter(|(_, skin)| joints[skin].iter().any(in_tree))
        .collect();
    Ok(Skeleton {
        nodes,
        parents,
        pairs,
        rank,
        above: parent_of,
    })
}
