const fs = require('fs');
const os = require('os');
const path = require('path');
const { packBundle, validateBundle } = require('../../src/main/transfer.js');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aigc-transfer-'));
}

describe('transfer.packBundle', () => {
  test('strips secrets from exported config', () => {
    const dir = tmpdir();
    fs.writeFileSync(
      path.join(dir, 'config.json'),
      JSON.stringify({ apiKey: 'sk-secret', arkApiKey: 'ark-secret', model: 'demo', _encSecrets: 'cipher' }),
    );
    fs.writeFileSync(path.join(dir, 'chats.json'), JSON.stringify({ groups: [] }));
    const b = packBundle(dir);
    const c = JSON.parse(b.files.config);
    expect(b.version).toBe(2);
    expect(c.apiKey).toBeUndefined();
    expect(c.arkApiKey).toBeUndefined();
    expect(c._encSecrets).toBeUndefined();
    expect(c.model).toBe('demo');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('transfer.validateBundle', () => {
  test('rejects bad chats', () => {
    const r = validateBundle({ files: { chats: '{"nope":1}' } });
    expect(r.ok).toBe(false);
  });
  test('accepts minimal valid bundle', () => {
    const r = validateBundle({ files: { chats: '{"groups":[]}' } });
    expect(r.ok).toBe(true);
  });
});
