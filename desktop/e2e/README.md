# Installed desktop checks

Use Node 24, `npm ci --include=optional` and `npm --prefix desktop ci` at the repository root. Use a disposable, logged-in OS account with no existing installation, OpenTV data, credentials or MCP host configuration. Keep the screen unlocked. Each upgrade needs a fresh snapshot. NSIS modifies the current user's registry and shortcuts and can terminate running copies. The installer driver refuses an existing Windows installation. The upgrade driver also refuses existing default project and configuration directories. Restore the snapshot after every run, including a failure.

## Candidates

The [candidate workflow](../../.github/workflows/desktop-candidate.yml) runs Playwright against the installed app. For a local run use the candidate checkout and set `OPENTV_API_ENV=test` only for a test API build. Example commands assume the installer is in `desktop/release`.

On the Mac mini use the native architecture of Node and Xcode Command Line Tools.

```sh
export OPENTV_DISPOSABLE_USER=1
node desktop/e2e/install.mjs desktop/release/*-mac-arm64.dmg
```

On remote Windows use an interactive PowerShell 7 desktop as a standard user. Repeat with the affected user's locale, drive and TEMP policy when investigating OPEND-7306.

```powershell
$env:OPENTV_DISPOSABLE_USER = '1'
$env:OPENTV_REQUIRE_NSIS_LOG = '1'
$installer = Get-ChildItem -File desktop/release/*-setup.exe
node desktop/e2e/install.mjs $installer.FullName
```

The macOS driver attaches the DMG read-only, copies the app with ditto, detaches before launch and replaces the bundle after quit. Windows uses a Chinese path with spaces for the install and TEMP, omits /D on both reinstalls, checks shortcut targets and uninstall registration, and invokes the real uninstaller. It reports a warning if the shell has not indexed the AUMID. The driver verifies a real project ID, canvas edit and locale after replacement and on disk after removal. Updater cache, launcher and Codex reference presence are observations. No cleanup of external user data is attempted.

For a non-public Windows build the first install also tests rollback before launch. The driver locks `resources/app.asar` against renames, runs one copy of the installed uninstaller with `--updated` and stops after NSIS aborts. This simulates cancelling further retries. It verifies the installation, both HKCU commands and the merged HKCR view, then the smoke test launches the restored app. To run just the rollback check on an existing disposable per-user install, use `pwsh -File desktop/e2e/windows.ps1 Rollback -Root "<install directory>" -Report "<existing report directory>"` with the app closed.

For scope changes use a fresh Windows VM snapshot for **each** case. Run PowerShell 7 elevated as the same disposable user for both installs. Use the installer from the revision under test and set `$env:OPENTV_UPDATE_CHANNEL = 'test'` for a candidate. The driver leaves the machine installation in place for inspection. Restore the snapshot afterwards.

```powershell
$env:OPENTV_DISPOSABLE_USER = '1'
$installer = Get-ChildItem -File desktop/release/*-setup.exe
pwsh -File desktop/e2e/windows.ps1 Migrate -Root "$env:LOCALAPPDATA\OpenTV old" -Installer $installer.FullName -Fixture DeepLink
```

Use `Clean` for an ordinary switch, `DeepLink` to append an argument to the project command, or `Update` to change the update executable. Each case installs per user and then for all users in a different directory. `MissingOwner` starts with orphaned HKCU commands and no installation record. The driver checks both new HKLM commands, preservation of only the expected HKCU overrides and the resulting HKCR commands.

For Linux run `npm --prefix desktop run smoke:linux` on a packaged tree. Add `-- --missing` on a host without system FFmpeg. To run just one spec against an existing install, set `OPENTV_E2E_EXE` to the absolute executable and run `npm --prefix desktop run test:e2e -- shell.spec.mjs`. Installation, canvas, packaged and post-upgrade launches use Chromium CDP on loopback. Only the native shell spec needs Electron's Node inspector to mock dialogs and operate menus. It runs the installed ASAR and sidecar files in a temporary directory with the pinned development Electron. The installed binary and its fuses stay intact. The suite uses a separate home for each test, serial launches and real Electron IPC. It intercepts login before authorization, blocks external Chromium DNS and uses a local generation service. Second launch must restore the same visible, non-minimized window. Verify foreground focus on an interactive desktop. The native dialog tests inspect parameters. The candidate environment test suppresses OS relaunch and starts the next process with Playwright.

Reports go to `.e2e-artifacts/desktop` or `OPENTV_E2E_REPORTS`. Inspect `junit.xml`, `html/index.html` and failed traces with `desktop/node_modules/.bin/playwright show-trace <trace.zip>`. Treat traces as private. For NSIS read `nsis.jsonl` for free space, write probe, exit status and stage markers. The pinned builder requires a custom makensis for LogSet. The included hooks record bounded stages only with `OPENTV_NSIS_DIAGNOSTICS=1` in the test installer process. A failure before init may have no markers. Do not require markers from older releases.

## Previous release to candidate

[Desktop install check](../../.github/workflows/desktop-install-check.yml) is a separate read-only manual workflow on main for Windows x64 and macOS arm64. With no candidate ID it verifies the public stable installer against the GitHub release SHA-256 and OS signature, installs it and runs the compatible packaged spec. For a pre-release rehearsal, supply the completed main Desktop candidates run ID, choose restart or quit and optionally select the legacy Mac bundle name. Use signed prod API packages with a strictly higher stable version. No signing, publication or channel writes occur.

```sh
gh workflow run desktop-install-check.yml --ref main
gh workflow run desktop-install-check.yml --ref main -f candidate_run=RUN_ID -f mode=restart -f legacy=true
```

For local rehearsal verify the previous public installer checksum and signature first. Unpack the trusted candidate artifact into one directory per architecture, including `candidate-api-env.txt`, the generated latest YML, ZIP or setup EXE and its blockmap. Keep the previous blockmap alongside the baseline when available. Allow loopback and block external network access during the exercise, including for children launched by Explorer or ShipIt. Keep telemetry disabled. Use a clean snapshot with the disposable flag above and **unset** `OPENTV_REQUIRE_NSIS_LOG`.

```sh
# Mac mini. Repeat without --legacy and repeat with quit on separate snapshots.
node desktop/e2e/upgrade.mjs baseline/OpenDesign-TV-0.1.1-mac-arm64.dmg candidate/mac restart --legacy
```

```powershell
Remove-Item Env:OPENTV_REQUIRE_NSIS_LOG -ErrorAction SilentlyContinue
node desktop/e2e/upgrade.mjs baseline/OpenDesign-TV-0.1.1-win-x64-setup.exe candidate/win restart
```

Only the test controller changes the old process's electron-updater session via the main-process debugger. The session allows the ephemeral loopback origin only. It first tests a failed check, then serves the candidate after size and SHA-512 validation. The script chooses Later, verifies the old version and either rechecks to restart or quits normally. Restart requires an OS-visible window owned by the installed executable, a new sidecar PID, the target version and the original canvas via that sidecar. It never launches a replacement on the restart path. The quit branch checks for no runtime and opens the upgraded app itself. Windows waits for the staged installer to exit and verifies resources, registration and shortcuts before launching. Read `upgrade.json` for full and range request counts. Missing base caches can cause a full fallback. A successful full transfer does not certify differential delivery.

The UI and installation scripts use the same application ID as the build. App restarts can lose environment overrides. Keep production workstations out of this workflow. See [desktop parity](../../docs/qa/desktop-parity.md) for OS interactions, real accounts and notification checks.
