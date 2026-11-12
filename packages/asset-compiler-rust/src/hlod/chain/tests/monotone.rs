//! The world's DAG over the HLOD tree: each cell built or reported, the maps baked, each error
//! growing from a cell to its parent and each sphere holding its children's.
use super::super::builds::world_dag;
use super::*;
use trillion3d_math::vector::vecn::{length, sub};

#[test]
fn errors_stay_monotone_across_the_hlod() {
    let covers = covers();
    let instances = world(&covers, 2);
    let chain = tree(4);
    let (world, actors, _, failures, _) = built(&instances, |builder| {
        let jobs = prepared(&instances, &chain, builder);
        world_dag(&instances, &chain, builder, jobs)
    })
    .expect("world");
    // Each cell of the layer below has its actor or its failure with the reason, never both and
    // never neither: a shell that cannot be made is reported with its reason, never lost unsaid.
    let mut cells: Vec<(usize, usize)> =
        (actors.iter().map(|a| (chain[a.cell].actor_level, a.cell)))
            .chain(failures.iter().map(|&(layer, cell, _)| (layer, cell)))
            .collect();
    cells.sort_unstable();
    let expected: Vec<(usize, usize)> = (0..4).map(|c| (1, c)).chain([(2, 4), (3, 5)]).collect();
    assert_eq!(
        cells, expected,
        "each cell's actor or failure, once: {failures:?}"
    );
    assert!(
        failures.iter().all(|(_, _, reason)| !reason.is_empty()),
        "each failure says why"
    );
    assert!(!actors.is_empty(), "actors are built");
    for &(_, cell, _) in &failures {
        assert!(!world.cells.contains(&cell), "a failed cell holds no root");
    }
    // Its base colour and its normal map, the maps an approximated layer bakes by default.
    assert!(
        actors.iter().all(|a| a.images().len() == 2),
        "each wears its flattened material"
    );
    assert!(
        !world.groups.is_empty(),
        "the actors' geometry is simplified"
    );
    for group in &world.groups {
        for &child in &group.children {
            let child = &world.clusters[child];
            assert!(
                child.lod_error <= group.error,
                "{} > {}",
                child.lod_error,
                group.error
            );
            assert_eq!(child.parent_error, group.error);
        }
        for &output in &group.outputs {
            assert_eq!(world.clusters[output].lod_error, group.error);
            assert!(world.clusters[output].level > world.clusters[group.children[0]].level);
        }
    }
    for cluster in &world.clusters {
        assert!(cluster.lod_error <= cluster.parent_error);
        // A parent's sphere holds its child's, or the child's projected error can pass its own.
        let (s, p) = (cluster.sphere, cluster.parent_sphere);
        let apart = length(sub([s[0], s[1], s[2]], [p[0], p[1], p[2]]));
        let slack = p[3] * 1e-6 + 1e-6;
        assert!(apart + s[3] <= p[3] + slack, "{s:?} out of {p:?}");
    }
    for group in &world.groups {
        let actor = world.actors[group.outputs[0]];
        assert!(group.children.iter().all(|&c| world.actors[c] == actor));
    }
}
