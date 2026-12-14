const js = require('@eslint/js');
module.exports = [
  { ignores: ['node_modules/**','userData/**','legacy/**','vendor/**','backup/**','dist/**','_dev_*/**','_dev_tmp/**','_只读基线/**','docs/**','tests/fixtures/**','src/renderer/**'] },
  {
    files: ['src/main/**/*.js','scripts/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: { require:'readonly', module:'readonly', exports:'readonly', process:'readonly', __dirname:'readonly', __filename:'readonly', console:'readonly', Buffer:'readonly', URL:'readonly', setTimeout:'readonly', clearTimeout:'readonly', setInterval:'readonly', clearInterval:'readonly', TextDecoder:'readonly', TextEncoder:'readonly', crypto:'readonly', fetch:'readonly', Response:'readonly', Request:'readonly', Headers:'readonly', AbortController:'readonly' } },
    rules: { 'no-dupe-keys':'error', 'no-redeclare':'error', 'no-undef':'error', 'no-unreachable':'error' }
  },
  {
    files: ['tests/unit/**/*.test.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: { require:'readonly', module:'readonly', console:'readonly', Buffer:'readonly', process:'readonly', describe:'readonly', test:'readonly', it:'readonly', expect:'readonly', beforeAll:'readonly', afterAll:'readonly', beforeEach:'readonly', afterEach:'readonly' } },
    rules: { 'no-dupe-keys':'error', 'no-redeclare':'error', 'no-undef':'error' }
  }
];
