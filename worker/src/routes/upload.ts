import { Hono } from 'hono';
import { uploadImageToCloudinary } from '../lib/cloudinary';
import { rateLimit } from '../lib/rateLimit';
import { requireAdmin } from '../middleware/auth';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

// SVG intentionally excluded — it can carry embedded scripts.
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_SIZE = 5 * 1024 * 1024; // 5MB
const UPLOAD_FOLDER = 'techchasers/products';

router.post('/', requireAdmin, async (c) => {
  try {
    const user = c.get('user');
    const { allowed, retryAfter } = await rateLimit(
      c.env,
      `upload:${user?.userId ?? 'unknown'}`,
      30,
      60 * 1000
    );
    if (!allowed) {
      return c.json(
        { success: false, error: 'Too many uploads. Please try again shortly.' },
        429,
        { 'Retry-After': String(retryAfter) }
      );
    }

    const formData = await c.req.formData().catch(() => null);
    const file = formData?.get('file');

    if (!(file instanceof File)) {
      return c.json({ success: false, error: 'No file provided' }, 400);
    }

    // Validate file type
    if (!ALLOWED_TYPES.includes(file.type)) {
      return c.json(
        {
          success: false,
          error: 'Invalid file type. Allowed: JPEG, PNG, WebP, GIF, SVG',
        },
        400
      );
    }

    // Validate file size
    if (file.size > MAX_SIZE) {
      return c.json({ success: false, error: 'File size must be less than 5MB' }, 400);
    }

    const result = await uploadImageToCloudinary(c.env, file, UPLOAD_FOLDER);

    return c.json(
      { success: true, data: { url: result.url, publicId: result.publicId } },
      201
    );
  } catch (error) {
    console.error('Upload error:', error);
    return c.json({ success: false, error: 'Internal server error' }, 500);
  }
});

export default router;
