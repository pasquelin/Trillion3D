//! What the fields hold beside the textures.
use super::{building_room, BUDGET_SHARE, LARGEST_AT_ONCE};

/// A budget that leaves room for `meshes` of `bytes` each in its share.
const fn budget_of(meshes: usize, bytes: usize) -> usize {
    meshes * bytes * BUDGET_SHARE
}

#[test]
fn the_room_of_the_meshes_being_built_holds_the_largest() {
    let largest: usize = [9, 7, 3, 1][..LARGEST_AT_ONCE].iter().sum();
    assert_eq!(building_room(&[3, 9, 1, 7], 0, 8), largest);
}

#[test]
fn small_meshes_take_a_worker_each_within_the_budget_share() {
    let meshes = [10; 1000];
    assert_eq!(building_room(&meshes, budget_of(100, 10), 8), 80);
    assert_eq!(building_room(&meshes, budget_of(5, 10), 8), 50);
}
