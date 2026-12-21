// Match build.mjs. Switching a test binary to prod never changes its OS identity.
module.exports = () => {
  const candidate = process.env.OPENTV_API_ENV === 'test' || process.env.OPENTV_UPDATE_CHANNEL === 'test';
  const name = candidate ? 'sig-dream Candidate' : 'sig-dream';
  return {
    appId: candidate ? 'com.chenshuo.sigdream.candidate' : 'com.chenshuo.sigdream',
    nsis: { shortcutName: name, uninstallDisplayName: name },
    protocols: [{ name, schemes: [candidate ? 'sig-dream-candidate' : 'sig-dream'] }],
    // A test install must never take over or uninstall the release associations.
    fileAssociations: candidate ? [] : [
      { ext: 'sigdream', mimeType: 'application/x-sig-dream' },
      { ext: 'sig-dream.zip', mimeType: 'application/x-sig-dream-zip' },
    ].map(({ ext, mimeType }) => ({
      ext, mimeType, name: 'SigDream.' + ext, description: 'sig-dream Project', role: 'Editor',
    })),
  };
};
