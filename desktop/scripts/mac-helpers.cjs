const { copyFile, mkdir } = require('node:fs/promises');
const { join } = require('node:path');
const { parsePlistFile, savePlistFile } = require('app-builder-lib/out/util/plist.js');

// An existing Agent may exec the 0.1.0 Helper before the new app ever runs
// (including an install on quit). Ship a separately signed copy at that path.
// Electron itself looks up the regular Helper by CFBundleName.
module.exports = async function addLegacyMacHelper(app) {
  const frameworks = join(app, 'Contents', 'Frameworks');
  const name = require('../package.json').productName + ' Helper';
  const source = join(frameworks, name + '.app', 'Contents');
  const legacy = join(frameworks, 'OpenTV Helper.app', 'Contents');
  const info = await parsePlistFile(join(source, 'Info.plist'));
  await mkdir(join(legacy, 'MacOS'), { recursive: true });
  await copyFile(join(source, 'MacOS', name), join(legacy, 'MacOS', 'OpenTV Helper'));
  await savePlistFile(join(legacy, 'Info.plist'), {
    ...info,
    CFBundleIdentifier: info.CFBundleIdentifier + '.legacy',
    CFBundleExecutable: 'OpenTV Helper',
  });
};
