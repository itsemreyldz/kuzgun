# Changelog

What changed for the people who use KUZGUN. The full notes of a version, in Turkish and English, are in [`releases/`](releases/) and on its [release page](https://github.com/itsemreyldz/kuzgun/releases).

## 3.2.1

Full notes: [releases/3.2.1.md](releases/3.2.1.md)

### Fixed
- An option in Settings no longer scrolls the whole window away; the bar and the tabs stay where they are.
- The first video on YouTube is not held back any more: KUZGUN no longer tries to skip its ads.
- The sound mark is steady in short gaps and goes at once when a video is paused or ends.
- The keys that mute and close a tab do not lie over each other.
- A scene of the new tab that stopped on a busy computer moves again when it is looked at.
- The cross of the small player is never taken for the way back, in whichever order the engine tells of it.
- A menu opened with the mouse has no focus ring on its first line; one opened with the keyboard has.

### Changed
- "YouTube ad skipper" is now "Hide YouTube ad boxes": it hides the boxes and mutes a video ad, and does not skip it.
- The open tab is one piece, and one sound button takes the place of the long capsule in the toolbar.
- KUZGUN Search has one row of categories, a readable width, a light and a dark look, and says that the query goes to Google.

## 3.2.0

Full notes: [releases/3.2.0.md](releases/3.2.0.md)

### Fixed
- KUZGUN no longer closes when two of its cards look at the clipboard at once.
- Locking the vault does not wait for a clipboard that another program holds.
- A site sees the browser's own `Notification`, not a stand-in that said "granted" and swallowed what it was given.
- A site is told what the engine says of itself, not the name of another browser with a version nobody released.
- Menus open in a fifth of the time and leave no memory behind.
- Opening a tab and changing tabs asks less of the computer, and a row with room for every tab no longer slides aside for a moment.
- A skipped YouTube ad ends in one go, and its last picture does not stay on the screen.
- The scene of a new tab goes on while it is seen, also behind KUZGUN's own menu and beside Settings.
- A sign-in window of a site stays tied to its page, and an address on the way back is asked for once.
- A form that did not reach its server is never sent again by itself.
- The desktop shortcut shows the new icon after an update.
- Removing KUZGUN after an update no longer leaves its vault files tied to a program that is gone.
- What is known of a page goes with its tab, and the last message goes when the vault locks.
- Nothing from a page in a private tab goes into the offline bag, the notes or a board.
- A picture of a very long page says that only its first 16,000 pixels were taken.

### Added
- Seven motion profiles, also with numbers of your own.
- Snow that piles, melts and can be built in; more scenes, and the example look Horizon.
- The history of a tab, two tabs side by side, groups kept for later, and a way back for most recent actions.
- Translation of marked text by your own model, listings by the square metre, notes tied to a moment of a video.
- The small player glides on when it is thrown, and lies against a near edge.
- A card that says why a page did not open, with a way to another browser.
- The licences of the parts KUZGUN is made of, in every package.

## 3.1.0

Full notes: [releases/3.1.0.md](releases/3.1.0.md)

## 3.0.3

Full notes: [releases/3.0.3.md](releases/3.0.3.md)

### Security
- The guard of a copied payment address puts it back as often as it is swapped in the seconds after the copy, tries again when the clipboard is held shut, and says so when another program wins.

### Fixed
- A new address or a pressed link is no longer lost while the page in front reports to KUZGUN; this was seen most on YouTube.
- A site with unsaved text no longer asks "Leave site?" when nobody is leaving it.
- When a new address brings no page, the address bar goes back to the page that is there.
- The page behind a tool window no longer turns black at times: its picture is waited for.
- Notes about unexpected stops tell the program, the interface and a page apart, are written once for each freeze, and carry the failure code, the library and the time the run was last seen.
- An address given to a page whose site forbids new windows arrives too.
- KUZGUN no longer starts itself again without end when its engine keeps stopping; it asks after the third time in two minutes.
- A tab with an engine of its own (another account, a tunnel) says so when that engine stops, and comes back on reload.
- A video that plays without a sound keeps its tab awake.
- Moving between many tabs is far quicker, and the memory it left behind is gone.
- In Windows' high contrast the switches, the chosen option and the field in use can be seen.
- Tab names and the name in the address field use the room beside them.
- The upper edge of the shelf on the new tab no longer turns into a lighter or darker strip at times.
- The shortcut on a menu's highlighted line, and the way on past a security warning, stay readable under the pointer.

### Added
- Page size (Ctrl and + − 0, or the menu), find in page and print have a place in the menu.
- A finished download says that it is temporary; closing asks before unsaved files are deleted.
- A saved file can be opened from Downloads, and several can be saved with one press.
- The first suggestion says what Enter will do; the offline page offers the copy you kept.
- Page drawing names the limits of Optimized one by one; Automatic also keeps the compatible way where there is a pen.

## 3.0.2

Full notes: [releases/3.0.2.md](releases/3.0.2.md)

### Added
- Standard use opens without a password: the vault stays encrypted and its key is sealed by Windows for the account.
- A recovery code for a vault that opens by itself, and a guest window with a temporary vault of its own.
- Pausing and resuming downloads, with a warning where the site cannot resume.
- Settings › Downloads: what happens to downloads when the vault locks.

### Changed
- The first setup takes three steps; appearance, privacy level and import are offered at the end.

### Fixed
- A download whose tab closed, or during which the vault locked, no longer stays "active" for ever.

### Security
- Windows notices name neither a watched page nor a research topic.
- Changing from Standard to Protected use gives the vault a new key.

## 3.0.1

Full notes: [releases/3.0.1.md](releases/3.0.1.md)

### Added
- A small player: one press takes the video in front into a window of its own; several videos are asked about.
- The command palette and the settings search know everyday words and forgive a wrong letter.

### Fixed
- "Mini mode" says that it shrinks the whole browser, so it is not taken for the small player.
- Clearing the history asks first; commands that delete are never preselected in a search.
- "Back to the original look" returns to the single row of a new installation instead of the two rows of 2.x.
- A tab whose video plays in the small window is not put to sleep.
- Media in a private tab is not listed while another tab is in front.
- Unexpected stops are noted by kind and time on this computer only, and can be switched off and deleted.
- The installer asks for no language during an update.

## 3.0.0 – KUZGUN Lykia

Full notes: [releases/3.0.0.md](releases/3.0.0.md)

### Added
- A single 48-pixel row that joins tabs and address; the two rows of 2.x remain a choice.
- Twelve themes, an accent colour kept readable, wallpapers, and ten optional atmospheres for the new tab.
- A drawing editor and a PDF studio with redaction that removes what is underneath.
- Named sessions, tab groups, selecting several tabs, and a way back after a crash.
- Site rules and permissions that can be given once.
- An update centre with a signature check, postponing and a way back to the previous version.
- Settings › Performance: how pages are drawn (Automatic, Optimized, Compatibility).

### Changed
- The installer speaks six languages, registers KUZGUN with Windows as a choice only, and keeps the vault when it is removed.
- The interface runs in an engine profile of its own, apart from the sites.
- A vault from 2.0.1 keeps its layout and look.

### Security
- CRX3 signatures are checked before an extension is unpacked.
- Work that finishes after a lock writes nothing.
- Encrypted DNS no longer falls back to plain DNS.
- Private tabs are left out of thumbnails and suggestions.

### Known limits
- No Windows code-signing certificate yet.
- Windows' text input process keeps some memory for each page opened after a text field, until you sign out. *Optimized* drawing avoids it; it is not the default because it has not been tried with a real screen reader.
- The MSI speaks Turkish only. The Android app is experimental.

## 2.0.1

See the [release page](https://github.com/itsemreyldz/kuzgun/releases/tag/v2.0.1).
