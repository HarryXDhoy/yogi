import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildZip, validateExtensionManifest } from '../../scripts/build-extension.mjs';

test('validateExtensionManifest succeeds on Yogi v2 clean-slate extension', () => {
  const res = validateExtensionManifest();
  assert.equal(res.valid, true, res.errors.join('; '));
});

test('deterministic zip packager bundles all v2 files and strips key for --webstore', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yogi-v2-pkg-'));
  try {
    const directZip = path.join(tmpDir, 'extension.zip');
    const storeZip = path.join(tmpDir, 'store.zip');
    buildZip({ output: directZip, webstore: false });
    buildZip({ output: storeZip, webstore: true });

    const directList = execFileSync('python3', ['-c', `import zipfile,sys; print("\\n".join(zipfile.ZipFile(sys.argv[1]).namelist()))`, directZip], { encoding: 'utf8' });
    assert.match(directList, /^extension\/manifest\.json$/m);
    assert.match(directList, /^extension\/welcome\.html$/m);
    assert.match(directList, /^extension\/sidepanel\.html$/m);
    assert.match(directList, /^extension\/sidepanel\.js$/m);
    assert.match(directList, /^extension\/ui\/tokens\.css$/m);
    assert.match(directList, /^extension\/ui\/components\.css$/m);
    assert.match(directList, /^extension\/ui\/motion\.css$/m);
    assert.match(directList, /^extension\/ui\/markdown\.js$/m);
    assert.match(directList, /^extension\/ui\/theme-sync\.js$/m);
    assert.match(directList, /^extension\/ui\/pet-loader\.js$/m);
    assert.match(directList, /^extension\/ui\/paywall\.js$/m);
    assert.match(directList, /^extension\/ui\/character-studio\.js$/m);
    assert.match(directList, /^extension\/ui\/info-popover\.js$/m);
    assert.match(directList, /^extension\/ui\/voice-picker\.js$/m);
    assert.match(directList, /^extension\/account-config\.js$/m);
    assert.match(directList, /^extension\/background\/history\.js$/m);
    assert.match(directList, /^extension\/background\/teammates\.js$/m);
    assert.match(directList, /^extension\/background\/icon-sync\.js$/m);
    assert.match(directList, /^extension\/background\/vault\.js$/m);
    assert.match(directList, /^extension\/background\/site-memory\.js$/m);
    assert.match(directList, /^extension\/background\/attachments\.js$/m);
    assert.match(directList, /^extension\/background\/anti-loop\.js$/m);
    assert.match(directList, /^extension\/background\/orchestrator\.js$/m);
    assert.match(directList, /^extension\/content\/pet-renderer\.js$/m);
    assert.match(directList, /^extension\/content\/confetti\.js$/m);
    assert.match(directList, /^extension\/content\/first-use-guide\.js$/m);
    assert.match(directList, /^extension\/content\/som-overlay\.js$/m);
    assert.match(directList, /^extension\/content\/corner-launcher\.js$/m);
    assert.match(directList, /^extension\/content\/companion-panel\.js$/m);
    assert.match(directList, /^extension\/content\/vault-capture\.js$/m);
    assert.match(directList, /^extension\/content\/selection-quote\.js$/m);
    assert.match(directList, /^extension\/offscreen\/voice-core\.js$/m);
    assert.match(directList, /^extension\/offscreen\/wakeword-core\.js$/m);
    assert.match(directList, /^extension\/offscreen\/voice\.js$/m);

    const storeManifestRaw = execFileSync('python3', ['-c', `import zipfile,sys; print(zipfile.ZipFile(sys.argv[1]).read("manifest.json").decode())`, storeZip], { encoding: 'utf8' });
    const storeManifest = JSON.parse(storeManifestRaw);
    assert.equal(storeManifest.key, undefined, 'Chrome Web Store build must strip manifest key');
    assert.equal(storeManifest.version, '2.10.0');
    assert.ok(storeManifest.permissions.includes('unlimitedStorage'));
    assert.ok(!storeManifest.permissions.includes('alarms'), 'Scheduled alarms permission must be removed');
    assert.ok(storeManifest.permissions.includes('sidePanel'));
    assert.ok(storeManifest.permissions.includes('tabGroups'));
    assert.ok(storeManifest.permissions.includes('notifications'));
    assert.ok(storeManifest.permissions.includes('downloads'));
    assert.ok((storeManifest.host_permissions || []).includes('https://yogi-yogi.vercel.app/*'), 'host_permissions must include official landing origin');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
