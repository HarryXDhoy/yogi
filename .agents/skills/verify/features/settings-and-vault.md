# Settings, Pricing & Local Vault

Settings lets users customize Yogi's character shape/color/pets, pick from 8 distinct voices, inspect or switch billing cycles with Monthly pricing as default, and manage local AES-GCM encrypted Vault logins.

## Sub-features

- `settings-studio` mounts `#characterStudioMount` with all 6 Yogi character shapes and custom pet uploads.
- `settings-pricing-monthly` initializes Monthly billing (`interval = 1`) as default with Annual discount highlighted and zero monthly usage meters.
- `settings-voice-picker` opens `#yogiVoicePickerModal` with 8 distinct voice shapes and color palettes.
- `settings-vault-local` encrypts saved site logins with WebCrypto AES-GCM in `chrome.storage.local` without ever persisting plaintext passwords.

## How to get to it (user POV)

- Click the gear icon in the Side Panel header.
- Right-click the Yogi extension icon and choose `Options`.
- Open `chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc/settings.html` in isolated verification.

## Driving it with verify-yogi

Preconditions:

- `node .agents/skills/verify/scripts/verify-yogi.mjs doctor` returns `"ok": true`.

- **Smoke check Settings baseline.** Run `node .agents/skills/verify/scripts/verify-yogi.mjs smoke settings --out /tmp/yogi-verify-settings`. Confirm `studio: true`, `hasMonthlyUsage: false`, `errors: []`, and `swErrors: []` in `report.json`.
- **Inspect visual evidence.** Read `/tmp/yogi-verify-settings/settings-general.png` to confirm sidebar layout, clean typography, and absence of stray dividers or monthly usage counters.
- **Full Vault, Voice Picker, and Billing cycle verification.** Run `node .agents/skills/verify/scripts/verify-yogi.mjs e2e --out /tmp/yogi-verify-e2e` and confirm Gates `C`, `I2`, `I4`, `J2`, `J4`, `K1`, and `K3` pass.

## Gotchas

- `chrome.storage.local` checks in Gate `I4` must prove ciphertext (`iv` + `ciphertext`) exists while plaintext credentials do not appear anywhere in serialized storage.
- Never leak live user credentials or API keys into screenshots or `report.json`.
