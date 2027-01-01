export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export const TEXT_FIELDS = [
  { name: 'title', label: 'Title', max: 80 },
  { name: 'nickname', label: 'Nickname', max: 30 },
  { name: 'description', label: 'Short description', max: 300 },
  { name: 'story', label: 'Story', max: 3000 },
];

export function normaliseText(value) {
  return String(value).replace(/\r\n?/g, '\n').trim();
}

const startsWith = (bytes, signature, offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((b, i) => bytes[offset + i] === b);

// The type comes from the file's own bytes, never from its name or declared type.
export function detectImageType(bytes) {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'image/webp';
  }
  return null;
}

const isFile = (value) => typeof value === 'object' && value !== null && typeof value.arrayBuffer === 'function';

// Returns { values, errors, data }; data is set only when there are no errors.
export async function validateBuild(formData) {
  const values = {};
  const errors = {};
  const data = {};

  for (const { name, label, max } of TEXT_FIELDS) {
    const raw = formData.get(name);
    const text = typeof raw === 'string' ? raw : '';
    values[name] = text;
    const clean = normaliseText(text);
    if (clean === '') {
      errors[name] = `Please fill in the ${label.toLowerCase()}.`;
    } else if (Array.from(clean).length > max) {
      errors[name] = `The ${label.toLowerCase()} is too long. Please use at most ${max} characters.`;
    } else {
      data[name] = clean;
    }
  }

  const file = formData.get('photo');
  if (!isFile(file) || file.size === 0) {
    errors.photo = 'Please choose a photo of your build.';
  } else if (file.size > MAX_PHOTO_BYTES) {
    errors.photo = 'That photo is too big. Please choose one that is 5 MB or smaller.';
  } else {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = detectImageType(bytes);
    if (!type) errors.photo = 'That file is not a JPEG, PNG or WebP photo. Please choose a different one.';
    else data.photo = { type, bytes };
  }

  const ok = Object.keys(errors).length === 0;
  return { values, errors, data: ok ? data : null };
}
