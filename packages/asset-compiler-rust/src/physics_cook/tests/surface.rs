//! The surface the page reads of a tile (`surface.rs`): its head, then its vertices and its
//! triangles as written; a height field's tile carries the grid as drawn, every vertex once; a mesh
//! tile carries its very triangles.
use super::{cluster, RAMP, RAMP_TRIANGLES};
use crate::compiler::cache::storage::object_path;
use crate::compiler::hierarchy::test_hierarchy;
use crate::dag::DagCluster;
use crate::physics_cook::cut::cook_primitive;
use crate::physics_cook::surface::{surface_bytes, SURFACE_MAGIC, SURFACE_VERSION};

/// The four head words of `bytes`, the magic as a word.
fn head(bytes: &[u8]) -> [u32; 4] {
    std::array::from_fn(|k| u32::from_le_bytes(bytes[4 * k..4 * k + 4].try_into().unwrap()))
}

/// The little-endian words of `bytes`.
fn words(bytes: &[u8]) -> Vec<u32> {
    bytes
        .chunks(4)
        .map(|w| u32::from_le_bytes(w.try_into().unwrap()))
        .collect()
}

// Behaviour: a surface is its 16-byte head, then three floats a vertex, then three ranks a
// triangle, little-endian, each value as written.
#[test]
fn a_surface_holds_its_head_its_vertices_and_its_triangles() {
    let bytes = surface_bytes(&RAMP, &RAMP_TRIANGLES);
    assert_eq!(&bytes[..4], SURFACE_MAGIC);
    assert_eq!(head(&bytes)[1..], [SURFACE_VERSION, 4, 2]);
    assert_eq!(bytes.len(), 16 + 4 * (12 + 6));
    let read = words(&bytes[16..]);
    let floats: Vec<f32> = read[..12].iter().map(|&w| f32::from_bits(w)).collect();
    assert_eq!(floats, RAMP);
    assert_eq!(read[12..], RAMP_TRIANGLES);
}

// Behaviour: a regular grid's one tile names its surface, an object of the cache holding the grid
// as drawn: its 25 vertices once each and its 32 triangles.
#[test]
fn a_height_field_tile_carries_the_grid_as_drawn() {
    let (n, mut pos, mut triangles) = (5u32, Vec::new(), Vec::new());
    for z in 0..n {
        for x in 0..n {
            pos.extend([x as f32, (x + z) as f32 * 0.25, z as f32]);
        }
    }
    for z in 0..n - 1 {
        for x in 0..n - 1 {
            let i = z * n + x;
            triangles.extend([i, i + n, i + 1, i + 1, i + n, i + n + 1]);
        }
    }
    let root =
        std::path::Path::new(env!("OUT_DIR")).join(format!("surface-{}", std::process::id()));
    let o = crate::tests::fixtures::options_in(&root);
    std::fs::create_dir_all(o.cache.join("native/objects")).unwrap();
    let cooked = cook_primitive(&o, &[], &[], &[], &pos, &triangles).unwrap();
    assert_eq!(cooked["kind"], "heightField");
    let surface = &cooked["tiles"][0]["surface"];
    let digest = surface["sha256"].as_str().unwrap();
    let bytes = std::fs::read(object_path(&o, digest)).unwrap();
    assert_eq!(surface["bytes"].as_u64(), Some(bytes.len() as u64));
    assert_eq!(head(&bytes)[1..], [SURFACE_VERSION, 25, 32]);
    // The first triangle as drawn, its corners first named in turn.
    assert_eq!(words(&bytes[16 + 4 * 75..])[..3], [0, 1, 2]);
    let _ = std::fs::remove_dir_all(&root);
}

// Behaviour: a mesh tile names its surface, an object of the cache holding the tile's very
// triangles: as many as the tile counts, every vertex within the tile's bounds, the first
// triangle's corners the source's first triangle's, in turn.
#[test]
fn a_mesh_tile_carries_its_triangles() {
    // A unit cube, its twelve triangles one cluster of level 0: no grid, its collision level 0;
    // its first triangle 0, 2, 3.
    let pos: Vec<f32> = (0..8u32)
        .flat_map(|k| [k & 1, (k >> 1) & 1, (k >> 2) & 1].map(|a| a as f32))
        .collect();
    let quads = [
        [0, 2, 3, 1],
        [4, 5, 7, 6],
        [0, 1, 5, 4],
        [2, 6, 7, 3],
        [0, 4, 6, 2],
        [1, 3, 7, 5],
    ];
    let source: Vec<u32> = quads
        .iter()
        .flat_map(|&[a, b, c, d]| [a, b, c, a, c, d])
        .collect();
    let dag = [DagCluster {
        indices: source.clone(),
        ..cluster(0, 0.0, f64::INFINITY)
    }];
    let (order, culling) = test_hierarchy(&pos, (&dag, &[]));
    let root =
        std::path::Path::new(env!("OUT_DIR")).join(format!("mesh-surface-{}", std::process::id()));
    let o = crate::tests::fixtures::options_in(&root);
    std::fs::create_dir_all(o.cache.join("native/objects")).unwrap();
    let cooked = cook_primitive(&o, &dag, &order, &culling, &pos, &source).unwrap();
    assert_eq!(cooked["kind"], "mesh");
    let tile = &cooked["tiles"][0];
    let digest = tile["surface"]["sha256"]
        .as_str()
        .expect("a mesh tile names its surface");
    let bytes = std::fs::read(object_path(&o, digest)).unwrap();
    assert_eq!(tile["surface"]["bytes"].as_u64(), Some(bytes.len() as u64));
    let [_, version, vertices, triangles] = head(&bytes);
    let counted = tile["triangles"].as_u64().unwrap();
    assert_eq!((version, u64::from(triangles)), (SURFACE_VERSION, counted));
    let floats: Vec<f32> = words(&bytes[16..16 + 12 * vertices as usize])
        .into_iter()
        .map(f32::from_bits)
        .collect();
    let bounds: Vec<f64> = tile["bounds"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    for (k, &v) in floats.iter().enumerate() {
        let a = k % 3;
        assert!(
            bounds[a] <= f64::from(v) && f64::from(v) <= bounds[3 + a],
            "{k}: {v}"
        );
    }
    let ranks = words(&bytes[16 + 12 * vertices as usize..]);
    let corner = |at: &[f32], r: u32| at[3 * r as usize..3 * r as usize + 3].to_vec();
    let read: Vec<_> = ranks[..3].iter().map(|&r| corner(&floats[..], r)).collect();
    let drawn: Vec<_> = source[..3].iter().map(|&s| corner(&pos[..], s)).collect();
    assert_eq!(read, drawn);
    let _ = std::fs::remove_dir_all(&root);
}
