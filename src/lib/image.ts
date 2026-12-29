const ALLOWED_REMOTE_IMAGE_HOSTS = new Set([
  'res.cloudinary.com',
  'images.unsplash.com',
  'cdn.pixabay.com',
]);

export function isAllowedImageSource(src?: string): src is string {
  if (!src) return false;
  if (src.startsWith('/')) return true;

  try {
    const url = new URL(src);
    return url.protocol === 'https:' && ALLOWED_REMOTE_IMAGE_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

const CLOUDINARY_IMAGE_UPLOAD = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;

/** A transformation segment is `f_auto`, `q_auto:good`, `w_800,c_fill`, … — never `v1234`. */
function isTransformationSegment(segment: string): boolean {
  return segment
    .split(',')
    .every((part) => /^[a-z]{1,3}_[^/]*$/.test(part));
}

/**
 * Adds Cloudinary delivery transformations to a stored image URL.
 *
 * `f_auto` negotiates AVIF/WebP per browser and `q_auto` lets Cloudinary pick
 * the quality, which is where most of the byte savings come from. Existing
 * transformations are kept and only missing keys are appended, so an already
 * optimised URL is never rewritten or double-prefixed. Non-Cloudinary URLs and
 * unparseable input pass through untouched.
 */
export function optimizeImageUrl(src: string | undefined, width?: number): string {
  if (!src) return src ?? '';

  const match = CLOUDINARY_IMAGE_UPLOAD.exec(src);
  if (!match) return src;

  const [, prefix, remainder] = match;
  const [path, query] = remainder.split('?');
  const segments = path.split('/');
  const hasTransformation = segments.length > 1 && isTransformationSegment(segments[0]);

  const existing = hasTransformation ? segments[0].split(',') : [];
  const next = [...existing];

  if (!existing.some((part) => part.startsWith('f_'))) next.push('f_auto');
  if (!existing.some((part) => part.startsWith('q_'))) next.push('q_auto');
  if (width && width > 0 && !existing.some((part) => part.startsWith('w_'))) {
    next.push(`w_${Math.round(width)}`);
  }

  const rest = hasTransformation ? segments.slice(1).join('/') : segments.join('/');
  const suffix = query ? `?${query}` : '';

  return `${prefix}${next.join(',')}/${rest}${suffix}`;
}
