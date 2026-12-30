//! "Hardware profile": one coherent set of the values websites fingerprint
//! with. It stays the same until the user rotates it, so a site sees a stable,
//! ordinary-looking Windows PC rather than values that change on every read.
//!
//! Only combinations that exist in the wild are offered, and neither the browser engine
//! nor its version is ever faked (that would contradict what the engine can do).

use crate::crypto::blake3_hex;
use crate::shield::FINGERPRINT_GUARD_JS;
use serde::Serialize;
use serde_json::json;

/// Placeholder in the guard script that receives the profile.
const SLOT: &str = "/*__KZ_PROFILE__*/null";
/// Placeholder that receives this run's noise seed.
const SESSION_SLOT: &str = "/*__KZ_SESSION__*/0";

/// The guard script of this run: the chosen profile, and noise drawn once per
/// start, so a page reads the same twice today and something else tomorrow.
pub fn session_guard(profile: Option<&HardwareProfile>) -> String {
    static SESSION: std::sync::OnceLock<u32> = std::sync::OnceLock::new();
    let seed = *SESSION.get_or_init(|| random_seed().unwrap_or(0));
    let base = profile.map_or_else(|| FINGERPRINT_GUARD_JS.to_string(), HardwareProfile::guard_script);
    base.replacen(SESSION_SLOT, &seed.to_string(), 1)
}

const CORES: [u32; 4] = [4, 8, 12, 16];
const MEMORY_GB: [u32; 2] = [4, 8];
const SCREENS: [(u32, u32); 5] = [(1366, 768), (1536, 864), (1600, 900), (1920, 1080), (2560, 1440)];
const GPUS: [(&str, &str); 4] = [
    ("Google Inc. (Intel)", "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)"),
    ("Google Inc. (Intel)", "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)"),
    ("Google Inc. (NVIDIA)", "ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11 vs_5_0 ps_5_0, D3D11)"),
    ("Google Inc. (AMD)", "ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)"),
];
/// The family of the engine that runs here.
const BRAND: &str = "Microsoft Edge";
/// Client-hint platform versions of Windows 10 and Windows 11.
const WINDOWS: [&str; 2] = ["10.0.0", "15.0.0"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HardwareProfile {
    /// Short label shown to the user.
    pub id: String,
    pub seed: u32,
    pub cores: u32,
    pub memory_gb: u32,
    pub screen_w: u32,
    pub screen_h: u32,
    pub gpu_vendor: &'static str,
    pub gpu_renderer: &'static str,
    pub brand: &'static str,
    pub platform_version: &'static str,
}

impl HardwareProfile {
    pub fn from_seed(seed: u32) -> Self {
        let digest = blake3_hex(&seed.to_le_bytes());
        // One byte of the digest per choice.
        let pick = |i: usize, n: usize| usize::from_str_radix(&digest[i * 2..i * 2 + 2], 16).unwrap_or(0) % n;
        let screen = SCREENS[pick(2, SCREENS.len())];
        let gpu = GPUS[pick(3, GPUS.len())];
        Self {
            id: digest[24..32].to_ascii_uppercase(),
            seed,
            cores: CORES[pick(0, CORES.len())],
            memory_gb: MEMORY_GB[pick(1, MEMORY_GB.len())],
            screen_w: screen.0,
            screen_h: screen.1,
            gpu_vendor: gpu.0,
            gpu_renderer: gpu.1,
            brand: BRAND,
            platform_version: WINDOWS[pick(5, WINDOWS.len())],
        }
    }

    /// The fingerprint guard carrying this profile.
    pub fn guard_script(&self) -> String {
        let profile = json!({
            "seed": self.seed,
            "cores": self.cores,
            "memory": self.memory_gb,
            "screen": [self.screen_w, self.screen_h],
            "vendor": self.gpu_vendor,
            "renderer": self.gpu_renderer,
        });
        FINGERPRINT_GUARD_JS.replacen(SLOT, &profile.to_string(), 1)
    }

    /// Parameters of the DevTools `Emulation.setUserAgentOverride` call, which keeps the header,
    /// `navigator.userAgent` and the client hints telling one story. `told` is what the engine says of itself, name and
    /// full version, and is passed on as it is: a browser it is not, or a version nobody released, is a contradiction
    /// that sites check for. Only the edition of Windows is the profile's.
    pub fn user_agent_override(&self, told: &[(String, String)]) -> Option<String> {
        let major = |version: &str| version.split('.').next().unwrap_or_default().to_string();
        let chromium = told.iter().find(|(name, _)| name == "Chromium").map(|(_, v)| major(v)).filter(|m| !m.is_empty())?;
        let brands = |version: &dyn Fn(&str) -> String| -> Vec<_> {
            told.iter().map(|(name, v)| json!({ "brand": name, "version": version(v) })).collect()
        };
        Some(
            json!({
                "userAgent": format!(
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) \
                     Chrome/{chromium}.0.0.0 Safari/537.36 Edg/{chromium}.0.0.0"
                ),
                "platform": "Win32",
                "userAgentMetadata": {
                    "brands": brands(&major),
                    "fullVersionList": brands(&str::to_string),
                    "platform": "Windows",
                    "platformVersion": self.platform_version,
                    "architecture": "x86",
                    "bitness": "64",
                    "model": "",
                    "mobile": false,
                    "wow64": false,
                },
            })
            .to_string(),
        )
    }
}

/// A new non-zero seed (zero means "not chosen yet").
pub fn random_seed() -> crate::Result<u32> {
    loop {
        let seed = u32::from_le_bytes(crate::crypto::random_bytes::<4>()?);
        if seed != 0 {
            return Ok(seed);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_seed_always_gives_the_same_ordinary_profile() {
        let a = HardwareProfile::from_seed(7);
        assert_eq!(a, HardwareProfile::from_seed(7));
        assert_eq!(a.id.len(), 8);
        assert!(CORES.contains(&a.cores) && MEMORY_GB.contains(&a.memory_gb));
        assert!(SCREENS.contains(&(a.screen_w, a.screen_h)));
        let distinct: std::collections::HashSet<String> = (1..200).map(|s| HardwareProfile::from_seed(s).id).collect();
        assert_eq!(distinct.len(), 199);
        assert_ne!(random_seed().unwrap(), 0);
    }

    #[test]
    fn the_guard_script_carries_the_profile() {
        assert!(FINGERPRINT_GUARD_JS.contains(SLOT), "the placeholder must exist");
        let p = HardwareProfile::from_seed(42);
        let js = p.guard_script();
        assert!(!js.contains(SLOT));
        assert!(js.contains(p.gpu_renderer) && js.contains("\"seed\":42"));
    }

    #[test]
    fn the_noise_seed_is_drawn_once_a_run_and_is_not_the_stored_one() {
        assert!(FINGERPRINT_GUARD_JS.contains(SESSION_SLOT));
        let profile = HardwareProfile::from_seed(42);
        let with = session_guard(Some(&profile));
        let without = session_guard(None);
        let seed = |js: &str| js.split("const SESSION = ").nth(1).and_then(|r| r.split(';').next()).unwrap().parse::<u32>().unwrap();
        assert!(!with.contains(SESSION_SLOT) && !without.contains(SESSION_SLOT));
        assert!(seed(&with) != 0 && seed(&with) == seed(&without), "one number for the whole run");
        assert!(with.contains(profile.gpu_renderer) && without.contains("const PROFILE = /*__KZ_PROFILE__*/null"));
    }

    #[test]
    fn sites_are_told_what_the_engine_says_of_itself() {
        let told: Vec<(String, String)> = [("Microsoft Edge", "141.0.3537.57"), ("Chromium", "141.0.7390.55"), ("Not/A)Brand", "8.0.0.0")]
            .map(|(name, version)| (name.to_string(), version.to_string()))
            .to_vec();
        for seed in 1..40 {
            let p = HardwareProfile::from_seed(seed);
            assert_eq!(p.brand, "Microsoft Edge");
            let v: serde_json::Value = serde_json::from_str(&p.user_agent_override(&told).unwrap()).unwrap();
            assert!(v["userAgent"].as_str().unwrap().ends_with("Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0"));
            let hints = &v["userAgentMetadata"];
            for (i, (name, version)) in told.iter().enumerate() {
                assert_eq!(hints["fullVersionList"][i], json!({ "brand": name, "version": version }));
                assert_eq!(hints["brands"][i], json!({ "brand": name, "version": version.split('.').next() }));
            }
            assert_eq!(hints["platformVersion"], p.platform_version);
        }
        assert!(HardwareProfile::from_seed(1).user_agent_override(&[]).is_none(), "not known yet: the engine speaks for itself");
    }
}
