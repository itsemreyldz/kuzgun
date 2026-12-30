# Privacy Policy — KUZGUN

Last updated: 25 December 2026

This is a translation. If it differs from the [Turkish original](../../PRIVACY.md), the Turkish text applies.

## In short

KUZGUN has no server. The app sends no telemetry, usage statistics, crash reports, advertising identifier or similar data to its developers or to anyone else. No account is created.

A browser still connects to the network. Every connection that KUZGUN **makes itself or routes on your behalf** is written below.

## What is stored on your device

| Data | Where | Protection |
|---|---|---|
| Bookmarks (with their notes and card covers), history, session, postponed tabs, Quick Dock list, sites you pinned to the home page and news feed addresses, daily block counts, settings, site exceptions, lists of sites to clear on closing and of addresses you block, the address you gave for e-mail aliases, CSS and JavaScript you wrote for sites, work canvas boards (notes, quotations, tables, addresses), workflows you saved, research topics and the last 30 reports, records of the built-in add-ons (product prices, bibliography, flash cards, sites closed during focus, feed addresses read, your portfolio, tunnel addresses), tools and themes you installed from the store or a file, hardware profile seed | Vault file | XChaCha20-Poly1305. In Protected use the key is made from your master password with Argon2id; the master password cannot be recovered. In Standard use the next row applies. |
| If you choose Standard use, the key of the vault (`device.bin`) | Vault folder | Locked to your Windows account by the data protection of Windows (DPAPI). Anyone who can use that account, and any program that runs in it, can open the vault. Deleted when you change to Protected use, and the vault then gets a new key. |
| If you make a recovery code, a second copy of the vault key (`device-code.bin`) | Vault folder | Encrypted with the code. The code is not stored; it is shown only when it is made. A new code, or changing to Protected use, makes the old one worthless. |
| Temporary data of a guest session | A separate folder per session in the app data folder (`guest`) | Does not open the owner’s vault. Pages open as private ones; the folder is deleted when the session ends or, if it was cut off, at the next start of KUZGUN. Files the guest saved stay. |
| Passwords you save, user names, verification keys, encrypted notes, payment cards (the security code is not stored), passkeys you create in KUZGUN and the key that signs proof files | Vault file | The same encryption. Cannot be read while the vault is locked. |
| The vault of the second (decoy) password, if you set one up | A separate vault folder | The same encryption. Someone who examines the disk can see that there is a second vault. |
| A `.kuzgun-sync` file you export | The place you choose | XChaCha20-Poly1305 with a one-time code. KUZGUN does not delete the file. |
| Your site preferences (elements you hid, text size, video speed) and the paragraph fingerprints of at most the last 60 pages you looked at | Vault file | The same encryption. The fingerprints are not the text itself; they are deleted with your history. |
| Extensions you install and what they store | App data folder and WebView2 profile | Your Windows user account. **Not encrypted** with the vault. |
| Cookies, site data, cache | WebView2 profile folder | Your Windows user account. **Not encrypted** with the vault. "Clear session" deletes them. |
| Local memory, if you turn it on: the text of pages and PDFs you read, except private tabs, pages with a password field and search results (at most 3000 pages). Off by default | One encrypted file per page in the vault folder | The key is in the vault; the search index is built in memory only. A page removed from history is removed from memory too. |
| Files you add to the document vault and pages you save to the bag | Separate encrypted files in the vault folder | Each file has its own key, and the key is in the vault. |
| The fingerprint unlock record, if you turn it on | Vault folder (Keychain on iPhone) | Your master password, encrypted with a Windows Hello key; KUZGUN asks for your fingerprint before opening and a PIN is not enough. On a computer without a fingerprint reader it is deleted at the first password entry. This condition is inside KUZGUN: someone who knows your Windows PIN and runs their own program in your account can use the key. Deleted when you turn it off in Settings. |
| If you set up password recovery shares: your master password, encrypted with the key the shares form (`recovery-shares.bin`) | Vault folder | Cannot be opened without enough shares. The shares are not stored; they are shown only when created. Deleted when the password changes or you choose "invalidate". |
| The last 5 good snapshots of the vault (`backups/`; at most one every 12 hours) | Vault folder | Encrypted like the vault. If both vault copies cannot be read, the newest one is opened. Older ones are deleted when you clear history or the session and when the password changes. A bookmark, password or note you deleted may remain in old snapshots for a while. |
| If the program, the engine or a page stops unexpectedly, a short note (`crash.txt`: time, version, the part that stopped, its reason, the failure code and the name of the library, or the place in the code; 12 notes at most). The one line the program writes while it is breaking (`last-words.txt`) becomes such a note at the next start and is deleted | Data folder | No page name or address is written. After a run that was cut off, Windows’ own log is looked at once, and only an entry that names this copy of KUZGUN is read. A note is only added to a problem report that you create. Deleted and switched off in System Status. |
| A problem report you save from System Status (version, system, setting switches, cleaned error lines) | The place you choose | Plain text; you see all of it before saving. Addresses, paths, e-mail and quoted text are removed. KUZGUN does not send it. |
| The state of the vault at the moment you choose "Go back to the previous version" (`vault_before_rollback.bin`) | Vault folder | Encrypted like the vault. Deleted when you clear history and when the password changes. |
| A `.kuzgun-vault` file or picture package you take | The place you choose | Encrypted with the package password. The file also carries history, open tabs, documents and local memory. KUZGUN does not delete it. |
| Lines written when values you watch change | App data folder (`watch-events.jsonl`) | **Not encrypted**, so that your own tools can read it. Contains the name of the watch, the address and the value. |
| Cookies and site data of the Work, Personal and Shopping containers and of temporary tabs | A separate profile per container in the app data folder | Your Windows user account. **Not encrypted** with the vault. "Clear session" deletes them; a temporary tab's data is deleted when the tab closes. |
| The volume serial number and name of a USB key, if you set one | App data folder (`usbkey.json`) | **Not encrypted**: it must be recognised while the vault is locked. Deleted when you remove the key. Nothing is written to the drive. |
| The interface language you choose | App data folder (`language.txt`) | **Not encrypted**, so that the lock screen opens in that language too. Contains only the language code. |
| Cookies and site data of tunnelled tabs | A separate, temporary profile per proxy in the app data folder | Your Windows user account. **Not encrypted** with the vault. Deleted at the next start of KUZGUN and by "Clear session". |
| Downloads you did not save | Session cache | **Not encrypted**. Deleted when the session is cleared. When the vault locks, downloads of ordinary tabs go on unless you change that; the lock screen does not show their names. Those of private tabs are cancelled. |
| What happens to downloads when the vault locks | App data folder (`downloads.lock`) | **Not encrypted**: contains only the choice "pause" or "cancel". |
| Where the small player stands, its size, and whether it stays on top | App data folder (`player.place`) | **Not encrypted**: contains only the four edges of the window and one choice, nothing about the video. |
| Files you download and choose to "Save" | The place you choose | KUZGUN no longer manages them. |
| What you save in the Studio: PDF copies, CSV and JSON tables, screen recordings, proof files | The place you choose | **Not encrypted**. A proof file contains the page itself and its picture. A screen recording that is not saved is only in memory and is dropped when the vault locks. |
| Models you download from the model hub and the program that runs them | App data folder (`models`, `engine`) | **Not encrypted**: they are public files and contain no personal data. Removed from the model hub. |
| The current blocking list | App data folder | A general list whose signature was verified; contains no personal data. |

## Network connections

| When | To whom | What the other side sees | How to turn it off |
|---|---|---|---|
| When you open a site | That site and the resources it loads | Your IP address, browser information, the page you ask for | Shield blocks known trackers |
| When you give a site location permission from the Shield card (for at most the time you choose) | That site; the location is found by the Windows location service | Where you are. Windows may connect to its own service to find the location | Do not allow it, or take it back; permissions are always off at first and end when the vault locks |
| When you search from the address bar | Google (with KUZGUN Search on) or DuckDuckGo (with it off) | Your search and your IP address | Settings → KUZGUN Search |
| While you type an address (never in a private tab) | Your DNS resolver | The domain you type | Settings → Quick preconnect |
| When you have allowed currency conversion in the address bar and type a currency question there (e.g. "450 USD to TL") | Central Bank of the Republic of Türkiye (`tcmb.gov.tr`, a public daily rate file; Windows may fetch a missing intermediate certificate from its issuer, DigiCert) | Your IP address and request information; the amount you type is not sent | Do not type currency questions |
| When you ask for a link preview (with Alt, or by resting the pointer if "Preview while waiting" is on) | The site the link leads to (only secure links or the site you are on) | Your IP address and the page asked for; no cookies are sent | Settings → Link preview |
| When you use the local assistant (summary, question, translation, dictionary, subtitles, voice command) | The model or speech recognition server you run; it can only be on this computer or on your own network | The page text concerned, your question, the file or voice recording you choose; if you chose an embedding model for local memory, the text of stored pages and your search question; for the page agent and workflows, your task, the titles and addresses of open tabs, the page text read, tables, and the names of buttons and fields; for the night researcher, your question and the text read from sources; the part of the picture you select when you choose "Ask the local model" while reading from the screen | Do not use these features; a feature is off if the speech server address or the embedding model is empty |
| When you press "Send" in the API part of the Studio | The address you type | Your IP address and the method, headers and body you write; no cookies are sent and redirects are not followed | Do not use it |
| When you open a PDF on the web while local memory is on | The site the PDF is on | Your IP address and one more request for the same file (to read its text); no cookies are sent | Turn local memory off |
| When you choose "Download from link" or "Download in parts" in the downloads panel | The site the file is on; at most 4 connections for one file (no cookies or page address are sent) | Your IP address and the file asked for | Do not use it |
| When you save a file from the media panel (media being played, or pictures and sounds on the page) | The site the files are on (your saved login cookies are not sent) | Your IP address, the file asked for and the address of the site you are on (the address of the page if the file is on the same site) | Do not save |
| When you watch a value (as often as you choose, only while KUZGUN is open and the vault unlocked) | The site of the page you watch | Your IP address and the page asked for; no cookies are sent | Delete the watch |
| If you gave a watch your own automation address | Only that address, on this computer or your local network | The name of the watch, the page address, the old and new value | Leave the address empty |
| While the night researcher has an open topic (once a day, when the computer has been idle for 10 minutes; only while KUZGUN is open, the vault unlocked and your model server running) or when you choose "Research now" | The sites of the source addresses you wrote for the topic | Your IP address and the page asked for; no cookies are sent | Close or delete the topic |
| When you choose "Get the news" on the home page or add a feed | The site of the news feed you added | Your IP address and the feed file asked for; no cookies are sent | Remove the feed or do not press the button |
| When you prepare a file or text in the "Phone bridge" | The device on your local network that opens the QR address | The file or text you choose, **unencrypted** (HTTP). It is a single download at a random address and is open for at most 5 minutes | Close the panel |
| When you choose "Summarise page" | The site of the open page | The open page is read as it is on the screen; on a video page the subtitle file is requested from the site. In a sleeping tab the page is requested again. The summary is made on the device | Do not use it |
| Shortly after start and about every 6 hours (sooner again if no connection could be made) | GitHub (version and filter list; the beta version file first if you chose the Beta channel; the installation package of the new version if "Download in the background" is on) | Your IP address and the file asked for | Settings → Software update → Check automatically |
| When you confirm "Go back to the previous version" | GitHub (the signed installation file of that version) | Your IP address and the file asked for | Do not use it |
| When you turn on network optimisation | Cloudflare (1.1.1.1), or Google (8.8.8.8) if it does not answer | The domains you visit (encrypted DNS query) | Off by default |
| When you choose "Create pairing code" (for at most 5 minutes) | Devices on the same local network | That this computer listens on a port; data goes, encrypted, only to a device that knows the code | Cancel or close the panel |
| While a pairing code is open | Everyone on your local network (mDNS announcement) | A random KUZGUN name, your local IP address and port number; the name of your computer is not sent | Close the panel |
| When you choose "Find nearby devices" | Your local network (mDNS query) | That KUZGUN sync is being looked for | Do not use it |
| When you choose "Connect and sync" | The local network address you enter | Your IP address and end-to-end encrypted sync data | Do not use it |
| When you choose "Download" in the model hub | `huggingface.co` (model) and `github.com` (the program that runs it) and their download servers | Your IP address and the file asked for | Do not use it |
| When you choose "Create bridge code" (the code waits at most 5 minutes; the connection lasts until you close it or lock the vault) | The one device on your local network that knows the code | End-to-end encrypted: text you copy if you turn that on, canvas boards you share, summary texts | Close the bridge or lock the vault |
| When you choose "Connect to bridge" | The local network address you enter | Your IP address and the same end-to-end encrypted data | Do not use it |
| When you turn on the "Markets and portfolio" add-on and choose "Refresh"; every 5 minutes while the window is visible if the ticker is on | Central Bank of the Republic of Türkiye (`tcmb.gov.tr`), `api.gold-api.com`, `api.coingecko.com`, and `query1.finance.yahoo.com` (an unofficial endpoint) if you added shares | Your IP address; CoinGecko and Yahoo see the symbols on your list. Amounts and costs are not sent | The add-on is off by default |
| When you choose "Check saved passwords" in "Leak check" | `api.pwnedpasswords.com` (Have I Been Pwned) | Your IP address and only the first 5 characters of the SHA-1 digest of each password; password, user name and site are not sent | Do not use it |
| When you add a feed in the feed reader or choose "Refresh" | The site of the feed you added | Your IP address and the feed file asked for; no cookies are sent | Remove the feed |
| When you connect a tab or workspace to a tunnel | The proxy server you enter (or the Tor you run) | All page traffic of those tabs; sites see the address of the proxy instead of yours | Remove the tunnel; the add-on is off by default |
| When you choose "Get the store" in Add-ons → Store and when you look at a package | GitHub (`raw.githubusercontent.com`, the project's own repository) | Your IP address and the file asked for. The package is checked against the SHA-256 digest in the list | Do not press the button |
| When you turn on extension support and install an extension | The servers the extension connects to | What the extension sends | Off by default |
| Android: when unlocked, every 6 hours and when you choose "Check for updates"; the installation package if you choose "Update now" | GitHub (version file and `.apk`) | Your IP address and the file asked for | Turn off automatic updates (checking with the button still works) |

Update files are verified with an Ed25519 signature; an unsigned or altered file is not applied.

## The Android app

The vault is in the app's private area and is not included in Android backups. When the app closes, the addresses of open tabs are written to the vault (except private tabs). Documents you scan and pages you take with "Save offline" are kept encrypted in the document vault and opened in memory. Screenshots and the recent apps preview are off.

If you turn it on, unlocking with a fingerprint or face encrypts your master password with a key in the phone's secure hardware (StrongBox or TEE). The key works only with strong biometrics; the screen lock PIN or pattern does not open it, and it becomes invalid when a new fingerprint or face is added to the phone.

Photos are taken with the phone's camera app (KUZGUN does not ask for camera permission); the temporary file is deleted as soon as it is read. Voice commands work only with on-device speech recognition; if the phone has none, the feature does not work. The accelerometer is listened to only while "Shake to destroy" is on and KUZGUN is on the screen. While sound plays, the lock screen does not show the name of the page. The data saver, shake, background playback and Beta choices are stored on the phone **unencrypted**.

## What is done to pages on your device

KUZGUN Search, the cookie box rejecter, the YouTube ad box hider and night mode change the page that reaches you **only on your device**. Local OCR reads the picture of the open page with the OCR component built into Windows; the picture is kept in memory and not written to disk. QR codes are made on the device.

Tracking parameters in links are removed on the device before the page is requested. Lookalike addresses and deceptive file names are checked with rules on the device, without asking anyone. The "Hide sensitive information" tool reads the clipboard only when you choose "Take from clipboard".

While "Protect half-written text" is on (never in a private tab), plain text fields you type in are kept **only in memory**; password, card, code and IBAN fields are not taken, and the text is deleted when KUZGUN closes or the vault locks. While "Payment address protection" is on, the clipboard is watched for a few seconds after you copy an IBAN or wallet address from a page. "Save clean PDF" writes the file only to the place you choose.

The microphone opens only when you press a record button or turn on "Hands-free". It closes when the recording ends, when hands-free is turned off, when the vault locks or on the panic screen; web pages do not benefit from this permission. While hands-free is on, each sentence separated by silence is sent to your speech recognition server; those that do not begin with "Kuzgun" are dropped without being used. Page notes are kept in the encrypted vault. Summaries, answers and chats are kept only in memory and deleted when the vault locks. Quotation pictures are drawn on the device.

Merging and splitting PDFs, converting pictures, screenshots and reading aloud are done entirely on the device (reading aloud uses only voices installed in Windows). Converting audio and video runs the ffmpeg program on your computer. The basket is only in memory.

Documents are viewed in memory; a readable copy is written to disk only when you choose "Copy". A fake identity is made on the device and written to a form only when you ask. Account closing addresses come from a fixed list on the device. A change notification appears in the Windows notification centre; it does not say which page changed or its value.

The built-in add-ons are off at first and do not run until they are turned on. The price radar, bibliography, trap hunter, flash cards and designer tool read the open page on the device; the price radar keeps no record in a private tab or while history is off. Deep focus makes its ambient sound on the device.

The page traffic of a tunnelled tab either goes through the proxy or does not leave at all; names are resolved at the proxy and WebRTC makes no UDP connection. KUZGUN requests nothing itself for that tab (link preview, media saving, download in parts, value watching and local memory are off). The app's own requests (updates, feeds, markets, leak check) do not go through the tunnel.

Tools installed from the store or a file do not run in the browser engine but in an interpreter inside KUZGUN: they cannot reach the internet, files or the vault. A tool marked "Reads the page" gets the text of the open page only when you choose "Run".

The quick bar (Alt+Space, the key can be changed) is off by default. It searches the vault on the device and copies a password to the clipboard only when you choose it. "Translate" and "Ask the local model" send the text you type only to your model server.

The page agent and workflows read open pages on the device and do not see password and card fields. They ask for your approval before pressing an element or typing in a field (and, for the agent, before opening an address). When a research report is ready, the Windows notification shows only the name of the topic.

## Password manager, clipboard and sync

When you choose "Fill", the password is written only to a page at the address it was saved for. A payment card is filled only when you ask and only on secure pages. When you choose "Save the login on this page", the login form on the page is read once; it is not saved until you confirm. The password manager does not read forms in the background. User names, passwords and codes you copy are kept out of the Windows clipboard history and cloud clipboard and are deleted after 30 seconds; other apps on your computer can read the clipboard during that time.

Sync runs only when you start it and enter the code on the other screen. Bookmarks, folders, passwords, settings, theme, Shield exceptions and the addresses of open tabs are sent (except private and container tabs); history is not. The connection on the network is encrypted with X25519 and ML-KEM-768 together.

The live bridge, too, runs only when you set it up, and uses the same encryption. Clipboard sharing starts off at every connection; copies marked for Windows as "do not put in clipboard history" (including KUZGUN's passwords, cards and codes) are not sent. An incoming summary task is done with the model on this computer; you can turn this off in the bridge panel. Bridge keys are not stored.

The program downloaded by the model hub listens only on this computer (127.0.0.1), is started in a mode that does not go out to the network, and stops when KUZGUN closes, the vault locks or game mode is on.

## Moving from another browser

Only if you want, the bookmark and open tab files of Chrome, Edge, Brave and Firefox are read. Cookies and history are not transferred. The password store of the other browser is not opened; passwords are taken only from a CSV file that you export from that browser and choose.

If the copied parcel number card is on, the clipboard is read only when the new tab page appears, and its content is not sent anywhere.

## What KUZGUN cannot control

* Pages are drawn with the Microsoft Edge **WebView2** runtime. The behaviour and updates of this component are subject to Microsoft's terms and your Windows settings.
* WebView2's SmartScreen check is **turned off** so that addresses are not sent to Microsoft. In return you do not get its warnings about harmful sites.
* Extensions you install are third-party code. They can read and send the content of the pages you give them access to, including passwords you type there; their own connections are outside KUZGUN's control. Extensions cannot reach the encrypted vault.
* Sites you visit are subject to their own privacy policies. Fingerprinting protection and the hardware profile make tracking harder but **do not provide anonymity**; your IP address is not hidden.

## This website

KUZGUN's website is static: it uses no cookies, analytics or forms, and makes no request from your browser to any other service. If you choose the light or dark look, that choice is stored only in your browser. Download links take you to GitHub, which then sees your IP address. The service that hosts the site (Cloudflare) may keep its own access logs.

## Your rights and contact

The developers hold no data about you, so there is no record to delete or request. To delete your data, it is enough to uninstall the app and delete its data folder.

For questions: <https://github.com/itsemreyldz/kuzgun/issues>
