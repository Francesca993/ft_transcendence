import sharp from 'sharp';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_TASK = 20;
const MAX_IMAGE_PIXELS = 20_000_000;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const PDF = Buffer.from('%PDF-');
const EOF = Buffer.from('%%EOF');
const GIF87 = Buffer.from('GIF87a');
const GIF89 = Buffer.from('GIF89a');
const RIFF = Buffer.from('RIFF');
const WEBP = Buffer.from('WEBP');

export const ATTACHMENT_MIMES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'] as const;

export type AttachmentMime = (typeof ATTACHMENT_MIMES)[number];

const EXTENSION: Record<AttachmentMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const startsWith = (bytes: Buffer, signature: Buffer) =>
  bytes.length >= signature.length && bytes.subarray(0, signature.length).equals(signature);

// The declared type and the extension are ignored: only these signatures count.
export function attachmentMime(bytes: Buffer): AttachmentMime | undefined {
  if (startsWith(bytes, PNG)) return 'image/png';
  if (startsWith(bytes, JPEG)) return 'image/jpeg';
  if (bytes.length >= 6 && (bytes.subarray(0, 6).equals(GIF87) || bytes.subarray(0, 6).equals(GIF89))) return 'image/gif';
  if (bytes.length >= 12 && bytes.subarray(0, 4).equals(RIFF) && bytes.subarray(8, 12).equals(WEBP)) return 'image/webp';
  if (startsWith(bytes, PDF)) return 'application/pdf';
  return undefined;
}

// A signature is not enough: an image has to decode, and a PDF has to carry a version and a trailer.
// Decode failures are a rejected file, not an error in this check.
export async function loadableAttachment(bytes: Buffer): Promise<AttachmentMime | undefined> {
  const mime = attachmentMime(bytes);
  if (!mime) return undefined;
  if (mime === 'application/pdf') return pdfTrailer(bytes) ? mime : undefined;
  try {
    await sharp(bytes, { failOn: 'error', limitInputPixels: MAX_IMAGE_PIXELS, pages: 1, animated: false }).stats();
    return mime;
  } catch {
    return undefined;
  }
}

const pdfTrailer = (bytes: Buffer) => {
  if (bytes.length < 8 || !startsWith(bytes, PDF)) return false;
  if ((bytes[5] !== 0x31 && bytes[5] !== 0x32) || bytes[6] !== 0x2e) return false;
  const at = bytes.lastIndexOf(EOF);
  if (at < 0) return false;
  for (let index = at + EOF.length; index < bytes.length; index += 1) {
    const byte = bytes[index];
    if (byte !== 0x09 && byte !== 0x0a && byte !== 0x0d && byte !== 0x20) return false;
  }
  return true;
};

const takeChars = (value: string, max: number) => {
  let out = '';
  let count = 0;
  for (const char of value) {
    if (count === max) break;
    out += char;
    count += 1;
  }
  return out;
};

// Shown to people and put in Content-Disposition. The extension is the detected type, never the one in the upload name.
export function attachmentFileName(original: string, mime: AttachmentMime): string {
  const suffix = EXTENSION[mime];
  const base = original.replaceAll('\\', '/').split('/').pop() ?? '';
  let cleaned = '';
  for (const char of base) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) cleaned += char;
  }
  cleaned = cleaned.trim();
  const dot = cleaned.lastIndexOf('.');
  const suffixIsExtension = dot > 0 && /^[A-Za-z0-9]{1,8}$/.test(cleaned.slice(dot + 1));
  const stem = suffixIsExtension ? cleaned.slice(0, dot) : cleaned;
  const room = 200 - suffix.length - 1;
  const limited = takeChars(stem.length > 0 ? stem : 'file', room);
  return `${limited}.${suffix}`;
}

export function contentDisposition(kind: 'inline' | 'attachment', fileName: string): string {
  let ascii = '';
  for (const char of fileName) {
    const code = char.codePointAt(0) ?? 0;
    ascii += code < 0x20 || code > 0x7e || char === '"' || char === '\\' ? '_' : char;
  }
  const star = encodeURIComponent(fileName).replaceAll("'", '%27');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${star}`;
}
