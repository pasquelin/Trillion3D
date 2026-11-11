//! The surface the page reads of a tile (`surface.rs`): its head, then its vertices and its
//! triangles as written; a height field's tile carries the grid as drawn, every vertex once.
use super::{RAMP, RAMP_TRIANGLES};
use crate::compiler::cache::storage::object_path;
use crate::physics_cook::cut::cook_primitive;
use crate::physics_cook::surface::{surface_bytes, SURFACE_MAGIC, SURFACE_VERSION};

/// The four head words of `bytes`, the magic as a word.
fn head(bytes: &[u8]) -> [u32; 4] {
    std::array::from_fn(|k| u32::from_le_bytes(bytes[4 * k..4 * k + 4].try_into().unwrap()))
}

// Behaviour: a surface is its 16-byte head, then three floats a vertex, then three ranks a
// triangle, little-endian, each value as written.
#[test]
fn a_surface_holds_its_head_its_vertices_and_its_triangles() {
    let bytes = surface_bytes(&RAMP, &RAMP_TRIANGLES);
    assert_eq!(&bytes[..4], SURFACE_MAGIC);
    assert_eq!(head(&bytes)[1..], [SURFACE_VERSION, 4, 2]);
    assert_eq!(bytes.len(), 16 + 4 * (12 + 6));
    let words: Vec<u32> = bytes[16..]
        .chunks(4)
        .map(|w| u32::from_le_bytes(w.try_into().unwrap()))
        .collect();
    let floats: Vec<f32> = words[..12].iter().map(|&w| f32::from_bits(w)).collect();
    assert_eq!(floats, RAMP);
    assert_eq!(words[12..], RAMP_TRIANGLES);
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
    let words: Vec<u32> = bytes[16 + 4 * 75..]
        .chunks(4)
        .map(|w| u32::from_le_bytes(w.try_into().unwrap()))
        .collect();
    assert_eq!(words[..3], [0, 1, 2]);
    let _ = std::fs::remove_dir_all(&root);
}
