//! The objects each HLOD cell of the chain holds itself, as the table writes them (`records.rs`):
//! an HLOD 0 cell's are the placed objects whose HLOD 0 cell it is, each object one cell's; a cell
//! above holds none of its own. A cell stands for the objects of every cell under it, itself
//! included — what its actor is built of (`builds::world_dag`, its members) —: the table lists
//! each object once however many levels stand for it. An object is its node's rank in the
//! published scene; in a world, the actors that poured the objects (`ACTOR_EXTRA`) are named too,
//! each by its rank among the world's actors the table lists.
use super::Instance;
use crate::*;

/// The chain's objects: per cell, the node ranks of its own objects and the ranks among `ids` of
/// the world actors that poured them, each ascending; the world actors' ids, in the order of their
/// first object in the scene, none for objects no world actor poured.
#[derive(Default)]
pub(crate) struct ChainObjects {
    pub nodes: Vec<Vec<usize>>,
    pub actors: Vec<Vec<usize>>,
    pub ids: Vec<String>,
}

impl ChainObjects {
    /// The objects of `instances` in a chain of `cells` cells, `nodes` the published scene's: each
    /// object one of whose primitives places a triangle, in its HLOD 0 cell (`Instance::hlod`),
    /// as the cells above read them.
    pub(crate) fn of(instances: &[Instance], cells: usize, nodes: &[Value]) -> Self {
        let mut own: Vec<BTreeSet<usize>> = vec![BTreeSet::new(); cells];
        for instance in instances.iter().filter(|i| !i.cover.indices.is_empty()) {
            if let Some(objects) = own.get_mut(instance.hlod) {
                objects.insert(instance.node);
            }
        }
        // Each actor's rank, in the order of its first object in the scene.
        let placed: BTreeSet<usize> = own.iter().flatten().copied().collect();
        let (mut ids, mut ranks) = (Vec::new(), BTreeMap::<&str, usize>::new());
        let actor_of: BTreeMap<usize, usize> = (placed.into_iter())
            .filter_map(|node| {
                let id = nodes.get(node)?["extras"][ACTOR_EXTRA].as_str()?;
                let rank = *ranks.entry(id).or_insert_with(|| {
                    ids.push(id.to_string());
                    ids.len() - 1
                });
                Some((node, rank))
            })
            .collect();
        let actors = (own.iter())
            .map(|objects| {
                let ranks = objects
                    .iter()
                    .filter_map(|node| actor_of.get(node).copied());
                ranks.collect::<BTreeSet<_>>().into_iter().collect()
            })
            .collect();
        Self {
            nodes: own.into_iter().map(|o| o.into_iter().collect()).collect(),
            actors,
            ids,
        }
    }
}
