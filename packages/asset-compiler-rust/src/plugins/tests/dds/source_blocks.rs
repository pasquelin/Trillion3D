//! The blocks a DDS stores for a codec the GPU samples as is (BC4, BC5, BC7) come out of the
//! driver when the bake asks for them (`stored_blocks`), byte for byte, level by level: what the
//! bake keeps when they read back exactly as the chain (#51). A codec the engine holds in no pool
//! of its own (BC1) brings none.
use super::super::super::image as registry;
use super::{bc7_block, bytes, MAX_ALLOC, RAMP};
use registry::{BlockCodec, SourceBlocks};

fn blocks_of(file: &[u8]) -> Option<SourceBlocks> {
    registry::decode(file, MAX_ALLOC).unwrap_or_else(|reason| panic!("{reason}"));
    registry::stored_blocks(file, MAX_ALLOC)
}

#[test]
fn a_bc7_dds_hands_its_blocks_level_by_level() {
    let block = bc7_block();
    let blocks = blocks_of(&bytes::dx10(98, 4, 4, &block)).expect("BC7 blocks");
    assert_eq!(blocks.codec, BlockCodec::Bc7);
    assert_eq!(blocks.levels, vec![block.to_vec()]);
}

#[test]
fn every_stored_level_of_a_bc5_dds_is_handed_as_stored() {
    // 8 × 8: four blocks at level 0, one at level 1 (4 × 4), each its own bytes.
    let level0: Vec<u8> = (0..4u8)
        .flat_map(|n| {
            let mut red = bytes::ramp_block(200 - n, n, RAMP);
            red.extend(bytes::ramp_block(n, 100 + n, RAMP));
            red
        })
        .collect();
    let mut level1 = bytes::ramp_block(9, 90, RAMP);
    level1.extend(bytes::ramp_block(80, 8, RAMP));
    let payload = [level0.clone(), level1.clone()].concat();
    let file = bytes::container(bytes::fourcc_format(b"ATI2"), 8, 8, 2, &payload);
    let blocks = blocks_of(&file).expect("BC5 blocks");
    assert_eq!(blocks.codec, BlockCodec::Bc5);
    assert_eq!(blocks.levels, vec![level0, level1]);
}

#[test]
fn a_bc4_dds_hands_its_blocks_and_a_bc1_none() {
    let red = bytes::ramp_block(255, 0, RAMP);
    let file = bytes::container(bytes::fourcc_format(b"ATI1"), 4, 4, 1, &red);
    let blocks = blocks_of(&file).expect("BC4 blocks");
    assert_eq!((blocks.codec, blocks.levels), (BlockCodec::Bc4, vec![red]));
    let colour = bytes::color_block(RAMP.map(|i| i % 4));
    let file = bytes::container(bytes::fourcc_format(b"DXT1"), 4, 4, 1, &colour);
    assert!(blocks_of(&file).is_none(), "BC1 is held in no pool as is");
}
