const { kind, decode, tokens, pick } = require('../../src/main/library.js');

describe('library.kind', () => {
  test('classifies common extensions', () => {
    expect(kind('a.jpg')).toBe('image');
    expect(kind('b.MP4')).toBe('video');
    expect(kind('c.txt')).toBe('text');
    expect(kind('d.pdf')).toBe('document');
    expect(kind('e.exe')).toBe('binary');
  });
});

describe('library.decode', () => {
  test('utf-8 chinese', () => {
    expect(decode(Buffer.from('洛梵希汀', 'utf8'))).toBe('洛梵希汀');
  });
  test('utf-16le with BOM', () => {
    const b = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('测试', 'utf16le')]);
    expect(decode(b)).toBe('测试');
  });
});

describe('library.tokens', () => {
  test('chinese bigrams and latin tokens', () => {
    const t = tokens('洛梵希汀 SPA');
    expect(t).toContain('洛梵');
    expect(t).toContain('梵希');
    expect(t).toContain('spa');
  });
});

describe('library.pick', () => {
  test('ranks matching chunk first', () => {
    const rows = [
      { n: 1, text: '门店日常报表' },
      { n: 2, text: '封面设计稿' },
    ];
    expect(pick(rows, '封面', 1)[0].text).toContain('封面');
  });
});
