import type { Env } from '../types/env';

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  width?: number;
  height?: number;
}

interface CloudinaryApiResponse {
  secure_url?: string;
  public_id?: string;
  width?: number;
  height?: number;
  error?: { message?: string };
}

async function sha1Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function getConfig(env: Env): {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
} {
  const cloudName = env.CLOUDINARY_CLOUD_NAME;
  const apiKey = env.CLOUDINARY_API_KEY;
  const apiSecret = env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error(
      'Please define CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.',
    );
  }

  return { cloudName, apiKey, apiSecret };
}

/**
 * Signed upload straight to Cloudinary's REST API.
 *
 * The Node SDK cannot run on Workers, so the signature is computed with Web
 * Crypto: SHA-1 over the alphabetically sorted signed parameters followed by the
 * API secret — exactly what `cloudinary.utils.api_sign_request` does.
 */
export async function uploadImageToCloudinary(
  env: Env,
  file: File | Blob,
  folder = 'techchasers/products',
): Promise<CloudinaryUploadResult> {
  const { cloudName, apiKey, apiSecret } = getConfig(env);

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await sha1Hex(`folder=${folder}&timestamp=${timestamp}${apiSecret}`);

  const formData = new FormData();
  const filename = typeof File !== 'undefined' && file instanceof File ? file.name : 'upload';
  formData.append('file', file, filename);
  formData.append('api_key', apiKey);
  formData.append('timestamp', String(timestamp));
  formData.append('folder', folder);
  formData.append('signature', signature);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: 'POST',
    body: formData,
  });

  const payload = (await response.json().catch(() => null)) as CloudinaryApiResponse | null;

  if (!response.ok || !payload?.secure_url || !payload.public_id) {
    const message = payload?.error?.message || `Cloudinary upload failed (${response.status})`;
    throw new Error(message);
  }

  return {
    url: payload.secure_url,
    publicId: payload.public_id,
    width: payload.width,
    height: payload.height,
  };
}
