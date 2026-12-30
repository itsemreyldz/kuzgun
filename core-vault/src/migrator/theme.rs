//! How KUZGUN looks: one palette for the light side, one for the dark side, and what lies over them.
//! The colours themselves live in the interface (`shared-ui/src/lib/themes.ts`).

use super::is_hex_color;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};

/// A palette. Those before `Porcelain` are the looks of 2.x: a vault that had one keeps it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ThemePreset {
    Onyx,
    Frost,
    Emerald,
    Oled,
    White,
    Porcelain,
    #[default]
    Graphite,
    Glacier,
    Lavender,
    Midnight,
    Champagne,
    RoseQuartz,
    Ocean,
    Forest,
    Obsidian,
    /// Takes its tone from the wallpaper; has a light and a dark side.
    Adaptive,
    Titanium,
}

impl ThemePreset {
    pub fn fits_light(self) -> bool {
        use ThemePreset::*;
        matches!(self, White | Porcelain | Glacier | Lavender | Champagne | RoseQuartz | Adaptive)
    }

    pub fn fits_dark(self) -> bool {
        self == ThemePreset::Adaptive || !self.fits_light()
    }
}

/// Light or dark surfaces.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ThemeMode {
    Light,
    /// The dark side (the name is that of 2.0's dark look).
    Obsidian,
    /// Light or dark as the operating system is.
    #[default]
    System,
}

/// How much the interface moves. The system's "reduce motion" always wins.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum Motion {
    Off,
    Minimal,
    #[default]
    Balanced,
    Expressive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum Density {
    Compact,
    #[default]
    Balanced,
    Roomy,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum Corners {
    Crisp,
    #[default]
    Soft,
    Round,
}

/// Where the toolbar's faint tone comes from while `site_tint` is on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum Tone {
    /// The colour the page names for browser chrome.
    #[default]
    Site,
    Wallpaper,
    /// The open work space.
    Space,
}

/// The picture behind the new tab page. Every number is a percentage except `blur` (px).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Wallpaper {
    /// Empty: none. "own": the user's picture. Anything else names a picture of the package.
    pub id: String,
    pub x: u8,
    pub y: u8,
    pub scale: u16,
    pub brightness: u8,
    pub dim: u8,
    pub saturation: u8,
    pub blur: u8,
    /// Measured once on the user's own picture: its hue (none for a grey one) and how light it is.
    pub hue: Option<u16>,
    pub light: u8,
}

impl Default for Wallpaper {
    fn default() -> Self {
        Self { id: String::new(), x: 50, y: 50, scale: 100, brightness: 100, dim: 0, saturation: 100, blur: 0, hue: None, light: 50 }
    }
}

pub(super) fn wallpaper_id_ok(id: &str) -> bool {
    id.len() <= 32 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

impl Wallpaper {
    fn validated(mut self) -> Result<Wallpaper> {
        if !wallpaper_id_ok(&self.id) {
            return Err(Error::InvalidInput("unknown wallpaper"));
        }
        self.x = self.x.min(100);
        self.y = self.y.min(100);
        self.scale = self.scale.clamp(100, 300);
        self.brightness = self.brightness.clamp(50, 150);
        self.dim = self.dim.min(80);
        self.saturation = self.saturation.min(200);
        self.blur = self.blur.min(40);
        self.hue = self.hue.map(|h| h % 360);
        self.light = self.light.min(100);
        Ok(self)
    }
}

/// What moves behind the new tab page (`shared-ui/src/lib/atmosphere.ts`). Off unless chosen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Atmosphere {
    /// Empty: none.
    pub id: String,
    pub density: u8,
    pub speed: u8,
    /// -100 (to the left) to 100.
    pub wind: i8,
    /// It answers to the pointer.
    pub touch: bool,
    /// Snowballs, and the small discoveries of the other scenes.
    pub play: bool,
    /// Snow: how high it piles up, how fast it melts, how large its flakes are.
    pub pile: u8,
    pub melt: u8,
    pub grain: u8,
    /// How much of the computer it may take: "auto", "low", "balanced" or "high".
    pub quality: String,
}

impl Default for Atmosphere {
    fn default() -> Self {
        Self { id: String::new(), density: 50, speed: 50, wind: 10, touch: true, play: false, pile: 50, melt: 35, grain: 50, quality: "auto".into() }
    }
}

impl Atmosphere {
    fn validated(mut self) -> Result<Atmosphere> {
        const KNOWN: [&str; 11] = ["snow", "rain", "autumn", "sakura", "fireflies", "aurora", "ocean", "cove", "fog", "stars", "daylight"];
        if !self.id.is_empty() && !KNOWN.contains(&self.id.as_str()) {
            return Err(Error::InvalidInput("unknown atmosphere"));
        }
        self.density = self.density.min(100);
        self.speed = self.speed.min(100);
        self.wind = self.wind.clamp(-100, 100);
        self.pile = self.pile.min(100);
        self.melt = self.melt.min(100);
        self.grain = self.grain.min(100);
        if !["auto", "low", "balanced", "high"].contains(&self.quality.as_str()) {
            self.quality = "auto".into();
        }
        Ok(self)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Theme {
    /// The dark side.
    pub preset: ThemePreset,
    /// The light side.
    pub light_preset: ThemePreset,
    pub mode: ThemeMode,
    /// Use the accent each palette was drawn with instead of `accent`.
    pub accent_auto: bool,
    /// Primary accent chosen by the user.
    pub accent: String,
    /// Alert colour for panic / destructive actions.
    pub ghost_accent: String,
    pub glass_opacity: f32,
    /// Blur behind glass surfaces in px (0-48).
    pub glass_blur: u8,
    /// Give the toolbar a faint tone (see `tone`).
    pub site_tint: bool,
    pub tone: Tone,
    pub motion: Motion,
    pub moves: super::Moves,
    pub density: Density,
    pub corners: Corners,
    /// Size of the interface's text in percent.
    pub text_size: u8,
    pub wallpaper: Wallpaper,
    pub atmosphere: Atmosphere,
}

/// Çivit, the accent of the light side of Telek.
const BRAND_ACCENT: &str = "#394BA8";

impl Default for Theme {
    fn default() -> Self {
        Self {
            preset: ThemePreset::Midnight,
            light_preset: ThemePreset::Porcelain,
            mode: ThemeMode::System,
            accent_auto: true,
            accent: BRAND_ACCENT.into(),
            ghost_accent: "#E11D48".into(),
            glass_opacity: 0.92,
            glass_blur: 24,
            site_tint: true,
            tone: Tone::Site,
            motion: Motion::Balanced,
            moves: super::Moves::default(),
            density: Density::Balanced,
            corners: Corners::Soft,
            text_size: 100,
            wallpaper: Wallpaper { id: "lykia".into(), ..Wallpaper::default() },
            atmosphere: Atmosphere::default(),
        }
    }
}

impl Theme {
    /// The colour of what KUZGUN draws on pages: the user's own, or Çivit when each palette brings its own.
    pub fn page_accent(&self) -> &str {
        if self.accent_auto { BRAND_ACCENT } else { &self.accent }
    }

    /// Validate user-supplied colours and bring every number into its range.
    pub fn validated(mut self) -> Result<Theme> {
        if !is_hex_color(&self.accent) || !is_hex_color(&self.ghost_accent) {
            return Err(Error::InvalidInput("colors must be #RRGGBB"));
        }
        if !self.glass_opacity.is_finite() {
            return Err(Error::InvalidInput("glass opacity must be a number"));
        }
        if !self.preset.fits_dark() {
            self.preset = ThemePreset::Midnight;
        }
        if !self.light_preset.fits_light() {
            self.light_preset = ThemePreset::Porcelain;
        }
        self.glass_opacity = self.glass_opacity.clamp(0.3, 0.95);
        self.glass_blur = self.glass_blur.min(48);
        self.text_size = self.text_size.clamp(85, 130);
        self.moves = self.moves.validated();
        self.wallpaper = self.wallpaper.validated()?;
        self.atmosphere = self.atmosphere.validated()?;
        Ok(self)
    }
}
