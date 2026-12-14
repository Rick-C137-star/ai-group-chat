const fs = require('fs');
const path = require('path');
const p = path.join(__dirname, '..', 'vendor', 'ffmpeg', 'ffmpeg.exe');
if (!fs.existsSync(p)) {
  console.error('缺少 ffmpeg：' + p);
  console.error('请按 scripts/fetch-ffmpeg.md 放置 ffmpeg.exe 后再打包。');
  process.exit(1);
}
console.log('ffmpeg ok:', p);
