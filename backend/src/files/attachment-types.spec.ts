import { attachmentFileName, attachmentMime, contentDisposition, MAX_ATTACHMENT_BYTES } from './attachment-types.js';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const gif = Buffer.from('GIF89a');
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
const pdf = Buffer.from('%PDF-1.4\n');

describe('attachmentMime', () => {
  it.each([
    ['image/png', png],
    ['image/jpeg', jpeg],
    ['image/gif', gif],
    ['image/webp', webp],
    ['application/pdf', pdf],
  ] as const)('accepts %s from the signature', (mime, bytes) => {
    expect(attachmentMime(bytes)).toBe(mime);
  });

  it.each([
    Buffer.from(''),
    Buffer.from('not a file'),
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    Buffer.from('%pdf-1.4'),
    Buffer.from('GIF89'),
    Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    Buffer.from([0xff, 0xd8]),
    Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE')]),
    Buffer.from([0x4d, 0x5a]),
  ])('rejects bytes that are not a supported signature: %j', (bytes) => {
    expect(attachmentMime(bytes)).toBeUndefined();
  });

  it('does not treat the size limit as a signature problem', () => {
    const big = Buffer.concat([png, Buffer.alloc(MAX_ATTACHMENT_BYTES)]);
    expect(big.length).toBeGreaterThan(MAX_ATTACHMENT_BYTES);
    expect(attachmentMime(big)).toBe('image/png');
  });
});

describe('attachmentFileName', () => {
  it('keeps a plain name', () => {
    expect(attachmentFileName('scan.png', 'image/png')).toBe('scan.png');
  });

  it('drops directories and control characters', () => {
    expect(attachmentFileName('../../etc/passwd', 'application/pdf')).toBe('passwd');
    expect(attachmentFileName('a\u0000b\r\n.pdf', 'application/pdf')).toBe('ab.pdf');
  });

  it('replaces an empty name with the type extension', () => {
    expect(attachmentFileName('   ', 'image/jpeg')).toBe('file.jpg');
    expect(attachmentFileName('../', 'image/png')).toBe('file.png');
  });

  it('keeps at most 200 characters', () => {
    expect(attachmentFileName(`${'a'.repeat(250)}.png`, 'image/png')).toHaveLength(200);
  });
});

describe('contentDisposition', () => {
  it('offers the file inline or as a download and keeps quotes out of the header', () => {
    expect(contentDisposition('inline', 'a"b.png')).toBe(`inline; filename="a_b.png"; filename*=UTF-8''a%22b.png`);
    expect(contentDisposition('attachment', 'relazione.pdf')).toBe(
      `attachment; filename="relazione.pdf"; filename*=UTF-8''relazione.pdf`,
    );
  });
});
