const { sniff, shouldExtract } = require('../../src/main/doc-text.js');

describe('doc-text.sniff', () => {
  test('pdf magic', () => {
    expect(sniff(Buffer.from('%PDF-1.7\n'), 'a.pdf').format).toBe('pdf');
  });
  test('zip magic', () => {
    expect(sniff(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]), 'a.docx').format).toBe('zip');
  });
  test('executable magic', () => {
    expect(sniff(Buffer.from([0x4d, 0x5a, 0, 0]), 'a.exe').format).toBe('executable');
    expect(shouldExtract({ format: 'executable' }, 'a.exe')).toBe(false);
  });
  test('empty buffer', () => {
    expect(sniff(Buffer.alloc(0), '').format).toBe('empty');
  });
});
