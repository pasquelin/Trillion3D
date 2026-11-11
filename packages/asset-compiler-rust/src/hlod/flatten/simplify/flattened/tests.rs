//! A material a graph draws is baked on its objects' meshes (`on_mesh`), as a textured one is: its
//! look may change across them, which a full-frame quad read at one point would lose.
use super::*;
use crate::tests::graphs::{apart, library, tinted, write};
use serde_json::json;
use std::fs;
use trillion3d_page_codec::FLAG_NORMAL;

/// A floor of two triangles wearing material `material`, the mesh `mesh`, its first texture set
/// twice and one and a half times its own, its normal up.
fn floor(material: u64, mesh: usize) -> Part {
    let corners = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
    let positions = corners.iter().flat_map(|&[x, y]| [x, y, 0.0]).collect();
    let uv = corners
        .iter()
        .flat_map(|&[u, v]| [u * 2.0, v * 1.5])
        .collect();
    let carried = vec![
        Attribute {
            flag: FLAG_UV,
            width: 2,
            values: uv,
        },
        Attribute {
            flag: FLAG_NORMAL,
            width: 3,
            values: [0.0, 0.0, 1.0].repeat(4),
        },
    ];
    Part {
        material: Some(material),
        mesh,
        mirrored: false,
        geometry: (positions, carried, vec![0, 1, 2, 0, 2, 3]),
    }
}

// Behaviour: two floors, one wearing a textured material, the other a graph equal to it (`tinted`):
// each is baked on its own mesh, and the graph's entry holds the texels the plain one's does —
// its texture read across the floor, never one texel of it.
#[test]
fn a_graph_bakes_on_its_objects_mesh_as_the_textured_material_it_equals() {
    let dir = crate::tests::directories::scratch("simplify-graph", "tinted");
    write(&dir, "tinted.png", tinted);
    let plain = json!({"emissiveFactor": [0.3, 0.1, 0.0],
        "pbrMetallicRoughness": {"baseColorTexture": {"index": 0},
            "baseColorFactor": [0.5, 0.25, 1.0, 1.0], "roughnessFactor": 0.7,
            "metallicFactor": 0.2}});
    let materials = json!([plain, {"name": "tinted"}]);
    let library = library(&dir, (&["tinted.png"], materials), &[("tinted", "tinted")]);
    assert!(
        library.graph(Some(1)).is_some(),
        "the job draws it by its graph"
    );
    let parts = [floor(0, 0), floor(1, 1)];
    let homes = [0, 1].map(|object| Home { object, own: true });
    let made = flattened((&parts, &homes), (&library, Maps::default()), (16, false));
    let made = made.expect("the flattening");
    assert!(
        made.laid.iter().all(Option::is_some),
        "each baked on its mesh"
    );
    let (plain, graph) = (&made.entries[0].base.texels, &made.entries[1].base.texels);
    let off = apart(plain, graph);
    assert!(
        off <= 1,
        "{off} apart: {:?} against {:?}",
        &plain[..3],
        &graph[..3]
    );
    assert!(
        graph.iter().any(|texel| texel != &graph[0]),
        "its texture read"
    );
    fs::remove_dir_all(&dir).expect("cleanup");
}
