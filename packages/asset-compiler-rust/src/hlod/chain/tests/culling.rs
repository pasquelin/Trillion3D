//! Each HLOD cell's culling hierarchy in its records: the nodes after the groups, over the ranks its
//! clusters take in its order (`../merge.rs`, `in_culling_order`).
use super::decoded::decoded;
use super::{cooked, covers, world};

/// Each cell's culling nodes, after its groups, name its clusters by their ranks in it: every cluster
/// lies in exactly one leaf, and every node's box holds the boxes of the clusters below it.
#[test]
fn each_cell_carries_a_culling_hierarchy_over_its_ranks() {
    let covers = covers();
    let instances = world(&covers, 2);
    let cooked = cooked(&instances, 4).expect("cooked");
    let table = decoded(&cooked);
    let clusters = table["clusters"].as_array().expect("clusters");
    let mut owned = vec![0usize; clusters.len()];
    let cells = table["culling"].as_array().expect("culling");
    assert!(cells.len() > 1, "a hierarchy a cell");
    for cell in cells {
        let base = cell["cluster"].as_u64().expect("its first cluster") as usize;
        let nodes = cell["nodes"].as_array().expect("nodes");
        for node in nodes {
            let v: Vec<f64> = (node.as_array().expect("a node").iter())
                .map(|v| v.as_f64().expect("finite"))
                .collect();
            assert!(v[12] + v[13] <= nodes.len() as f64);
            let (first, pages) = (base + v[14] as usize, v[15] as usize);
            for rank in first..first + pages {
                owned[rank] += 1;
                let (min, max) = (&clusters[rank]["min"], &clusters[rank]["max"]);
                for a in 0..3 {
                    assert!(min[a].as_f64().unwrap() >= v[a]);
                    assert!(max[a].as_f64().unwrap() <= v[3 + a]);
                }
            }
        }
    }
    assert!(owned.iter().all(|&n| n == 1), "every cluster in one leaf");
}
