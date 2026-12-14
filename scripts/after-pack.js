const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
exports.default = async function afterPack(context) {
  const exe = require('path').join(context.appOutDir, 'AI群聊.exe');
  await flipFuses(exe, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });
  console.log('fuses applied to', exe);
};
