import sharp from 'sharp';
import { attachmentFileName, attachmentMime, contentDisposition, loadableAttachment, MAX_ATTACHMENT_BYTES } from './attachment-types.js';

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

  it('drops directories and control characters and keeps the detected extension', () => {
    expect(attachmentFileName('../../etc/passwd', 'application/pdf')).toBe('passwd.pdf');
    expect(attachmentFileName('../../etc/passwd.pdf', 'image/png')).toBe('passwd.png');
    expect(attachmentFileName('a\u0000b\r\n.pdf', 'application/pdf')).toBe('ab.pdf');
  });

  it('replaces an empty name with the type extension', () => {
    expect(attachmentFileName('   ', 'image/jpeg')).toBe('file.jpg');
    expect(attachmentFileName('../', 'image/png')).toBe('file.png');
  });

  it('keeps at most 200 characters and still ends with the detected extension', () => {
    const name = attachmentFileName(`${'a'.repeat(250)}.png`, 'image/png');
    expect(name).toHaveLength(200);
    expect(name.endsWith('.png')).toBe(true);
  });
});

const image = (format: 'png' | 'jpeg' | 'gif' | 'webp') =>
  sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 10, g: 20, b: 30 } } })
    .toFormat(format)
    .toBuffer();

describe('loadableAttachment', () => {
  it.each(['png', 'jpeg', 'gif', 'webp'] as const)('accepts a %s that decodes', async (format) => {
    const mime = format === 'jpeg' ? 'image/jpeg' : `image/${format}`;
    expect(await loadableAttachment(await image(format))).toBe(mime);
  });

  it('accepts a PDF with a version and a trailer', async () => {
    expect(await loadableAttachment(Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n'))).toBe('application/pdf');
    expect(await loadableAttachment(Buffer.from('%PDF-2.0\n%%EOF  \n'))).toBe('application/pdf');
  });

  it.each([
    ['truncated jpeg', Buffer.from([0xff, 0xd8, 0xff])],
    ['truncated png', png],
    ['truncated gif', gif],
    ['truncated webp', webp],
    ['pdf without a trailer', pdf],
    ['pdf with junk after the trailer', Buffer.from('%PDF-1.4\n%%EOF\nX')],
    ['pdf with an unsupported version', Buffer.from('%PDF-9.0\n%%EOF\n')],
  ] as const)('rejects a %s', async (_label, bytes) => {
    expect(await loadableAttachment(bytes)).toBeUndefined();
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
