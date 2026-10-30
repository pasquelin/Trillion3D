use super::*;

/// The voxel along each axis of the field a box of `size` would have at `settings`.
fn voxels(size: Vec3, settings: &DistanceFieldSettings) -> Vec3 {
    let bricks = mip0_bricks(size, settings);
    [0, 1, 2].map(|k| size[k] / (bricks[k] * DISTANCE_FIELD_UNIQUE_BRICK) as f64)
}

#[test]
fn a_small_mesh_is_one_tile_of_its_own_box_and_settings() {
    let settings = DistanceFieldSettings::default();
    let tiles = tiles([0.0; 3], [200.0; 3], &settings);
    assert_eq!(tiles, vec![([0.0; 3], [200.0; 3], settings)]);
}

#[test]
fn a_long_mesh_is_cut_along_its_length_into_tiles_that_hold_the_tile_voxel() {
    let (low, high) = ([-500.0, 20.0, -3.0], [121_500.0, 1700.0, 897.0]);
    let tiles = tiles(low, high, &DistanceFieldSettings::default());
    assert!(tiles.len() > 1);
    let (mut next, mut count) = (low[0], 0);
    for (from, to, settings) in &tiles {
        assert_eq!(from[0], next);
        next = to[0];
        assert!(to[0] > from[0]);
        assert!(to[0] - from[0] <= 126.0 * DISTANCE_FIELD_TILE_VOXEL);
        assert_eq!(
            (from[1], to[1], from[2], to[2]),
            (low[1], high[1], low[2], high[2])
        );
        let side = size(*from, *to);
        // The tile voxel, up to the rounding of a tile's side to whole bricks.
        for voxel in voxels(side, settings) {
            assert!(voxel <= DISTANCE_FIELD_TILE_VOXEL * 1.2, "{voxel}");
        }
        count += 1;
    }
    assert_eq!(next, high[0]);
    assert_eq!(count, tiles.len());
}

#[test]
fn a_wide_mesh_that_would_pass_the_most_tiles_keeps_its_one_field() {
    let settings = DistanceFieldSettings::default();
    let (low, high) = ([0.0, 0.0, 0.0], [80_000.0, 30.0, 183_050.0]);
    assert_eq!(tiles(low, high, &settings), vec![(low, high, settings)]);
}

#[test]
fn a_mesh_just_under_the_tile_voxel_stays_one_tile() {
    let settings = DistanceFieldSettings::default();
    // 18 bricks of 7 voxels of 39 cm.
    let side = 39.0 * 126.0;
    assert_eq!(voxels([side; 3], &settings), [39.0; 3]);
    assert_eq!(tiles([0.0; 3], [side; 3], &settings).len(), 1);
}

/// The bricks of a mesh a thousand units across, of scale 1, at the density `density`.
fn bricks(density: f64) -> [usize; 3] {
    let settings = DistanceFieldSettings {
        density,
        ..DistanceFieldSettings::default()
    };
    mip0_bricks([1000.0; 3], &settings)
}

#[test]
fn any_density_builds_a_field_held_between_one_brick_and_the_resolution_allowed() {
    // A scale of 1 holds half of 256 voxels, in bricks of 7: 18.
    assert_eq!(bricks(0.2), [18; 3]);
    assert_eq!(bricks(0.5), [18; 3]);
    assert_eq!(bricks(1.0e300), [18; 3]);
    assert_eq!(bricks(0.01), [1; 3]);
    assert_eq!(bricks(0.0), [1; 3]);
    assert_eq!(bricks(-3.0), [1; 3]);
}
