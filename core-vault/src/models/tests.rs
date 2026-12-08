use super::*;

fn computer(ram_mb: u64, vram_mb: u64, cores: u32) -> Hardware {
    Hardware { ram_mb, vram_mb, cores }
}

#[test]
fn every_file_is_pinned() {
    let all = MODELS.iter().map(|m| &m.download).chain([&ENGINE_CPU, &ENGINE_VULKAN]);
    for download in all {
        assert!(download.url.starts_with("https://"), "{}", download.url);
        assert!(!download.url.contains("/main/") && !download.url.contains("/latest/"), "{}", download.url);
        assert!(download.sha256.len() == 64 && download.sha256.bytes().all(|b| b.is_ascii_hexdigit()), "{}", download.url);
        assert!(download.bytes > 1_000_000);
    }
    assert!(MODELS.windows(2).all(|pair| pair[0].download.bytes < pair[1].download.bytes), "smallest first");
}

#[test]
fn recommends_what_the_computer_can_carry() {
    let best = |hw| recommend(hw).map(|m| m.id);
    // A strong card carries the largest; no card, the processor stops at 4B.
    assert_eq!(best(computer(32000, 12000, 12)), Some("qwen3-8b"));
    assert_eq!(best(computer(32000, 0, 12)), Some("qwen3-4b"));
    assert_eq!(best(computer(6000, 0, 4)), Some("qwen2.5-1.5b"));
    // A weak processor: nothing runs well, the smallest still runs.
    assert_eq!(best(computer(4000, 0, 2)), Some("qwen3-0.6b"));
    assert_eq!(best(computer(2000, 0, 2)), None);
}

#[test]
fn a_shared_graphics_memory_does_not_count_as_a_card() {
    let laptop = computer(16000, 512, 8);
    assert!(!laptop.uses_gpu());
    assert_eq!(laptop.engine().sha256, ENGINE_CPU.sha256);
    assert_eq!(fit(&MODELS[3], laptop), Fit::Slow);
    assert_eq!(computer(8000, 8000, 8).engine().sha256, ENGINE_VULKAN.sha256);
}
