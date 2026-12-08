//! The local model hub's catalogue: which open models and which build of the
//! llama.cpp engine can be fetched, and which of them suit this computer.
//!
//! Every file is pinned to one revision with its size and SHA-256, read from the
//! publisher's own listing; nothing else is accepted.

use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Download {
    pub url: &'static str,
    pub bytes: u64,
    pub sha256: &'static str,
}

#[derive(Debug)]
pub struct Model {
    pub id: &'static str,
    pub name: &'static str,
    pub license: &'static str,
    pub download: Download,
    /// Enough to hold the whole model on the graphics card.
    pub vram_mb: u64,
    /// Enough to run it on the processor.
    pub ram_mb: u64,
    /// Too heavy to answer quickly on a processor.
    pub slow_on_cpu: bool,
}

macro_rules! model {
    ($id:literal, $name:literal, $repo:literal, $rev:literal, $file:literal, $bytes:literal, $sha:literal, $vram:literal, $ram:literal, $slow:literal) => {
        Model {
            id: $id,
            name: $name,
            license: "Apache-2.0",
            download: Download { url: concat!("https://huggingface.co/", $repo, "/resolve/", $rev, "/", $file), bytes: $bytes, sha256: $sha },
            vram_mb: $vram,
            ram_mb: $ram,
            slow_on_cpu: $slow,
        }
    };
}

/// Smallest first.
pub const MODELS: [Model; 4] = [
    model!("qwen3-0.6b", "Qwen3 0.6B", "Qwen/Qwen3-0.6B-GGUF", "23749fefcc72300e3a2ad315e1317431b06b590a", "Qwen3-0.6B-Q8_0.gguf", 639446688, "9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031", 1500, 3500, false),
    model!("qwen2.5-1.5b", "Qwen2.5 1.5B", "Qwen/Qwen2.5-1.5B-Instruct-GGUF", "91cad51170dc346986eccefdc2dd33a9da36ead9", "qwen2.5-1.5b-instruct-q4_k_m.gguf", 1117320736, "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e", 2500, 5500, false),
    model!("qwen3-4b", "Qwen3 4B", "Qwen/Qwen3-4B-GGUF", "bc640142c66e1fdd12af0bd68f40445458f3869b", "Qwen3-4B-Q4_K_M.gguf", 2497280256, "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5", 4000, 7500, false),
    model!("qwen3-8b", "Qwen3 8B", "Qwen/Qwen3-8B-GGUF", "7c41481f57cb95916b40956ab2f0b139b296d974", "Qwen3-8B-Q4_K_M.gguf", 5027783488, "d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785", 7000, 15000, true),
];

/// llama.cpp b13077 for Windows x64 (MIT).
pub const ENGINE_CPU: Download = Download {
    url: "https://github.com/ggml-org/llama.cpp/releases/download/b13077/llama-b13077-bin-win-cpu-x64.zip",
    bytes: 25640500,
    sha256: "19dacdc381efc6791e5100e12ffa7708591a4c2ef22fac3149d135e0e036df26",
};
pub const ENGINE_VULKAN: Download = Download {
    url: "https://github.com/ggml-org/llama.cpp/releases/download/b13077/llama-b13077-bin-win-vulkan-x64.zip",
    bytes: 38722530,
    sha256: "fa068c7ffe6c52a3f4b1ecc91e169078f4790a0b171666e8f9990bd6078386ee",
};

#[derive(Debug, Clone, Copy, Default, Serialize)]
pub struct Hardware {
    pub ram_mb: u64,
    /// Memory of the strongest graphics card of its own; 0 without one.
    pub vram_mb: u64,
    pub cores: u32,
}

impl Hardware {
    /// Whether the graphics build of the engine is worth fetching.
    pub fn uses_gpu(&self) -> bool {
        self.vram_mb >= 2048
    }

    pub fn engine(&self) -> &'static Download {
        if self.uses_gpu() {
            &ENGINE_VULKAN
        } else {
            &ENGINE_CPU
        }
    }

    pub fn on_gpu(&self, model: &Model) -> bool {
        self.uses_gpu() && self.vram_mb >= model.vram_mb
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Fit {
    Good,
    Slow,
    TooBig,
}

pub fn fit(model: &Model, hardware: Hardware) -> Fit {
    if hardware.on_gpu(model) {
        Fit::Good
    } else if hardware.ram_mb < model.ram_mb {
        Fit::TooBig
    } else if model.slow_on_cpu || hardware.cores < 4 {
        Fit::Slow
    } else {
        Fit::Good
    }
}

/// The largest model that runs well here, or else the smallest that runs at all.
pub fn recommend(hardware: Hardware) -> Option<&'static Model> {
    MODELS
        .iter()
        .rev()
        .find(|m| fit(m, hardware) == Fit::Good)
        .or_else(|| MODELS.iter().find(|m| fit(m, hardware) != Fit::TooBig))
}

pub fn find(id: &str) -> Option<&'static Model> {
    MODELS.iter().find(|m| m.id == id)
}

#[cfg(test)]
mod tests;
