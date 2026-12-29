import { Hono } from 'hono';
import type { Context } from 'hono';
import { expirePendingOrders } from '../lib/pendingOrders';
import type { AppEnv } from '../types/env';

const router = new Hono<AppEnv>();

/**
 * Vercel cron called this on a schedule; the worker cron trigger calls the same
 * function directly, and this endpoint stays for manual/CI invocation.
 */
async function expireHandler(c: Context<AppEnv>) {
  const secret = c.env.CRON_SECRET;
  if (!secret || c.req.header('authorization') !== `Bearer ${secret}`) {
    return c.json({ success: false, error: 'Unauthorized' }, 401);
  }

  try {
    const expired = await expirePendingOrders(c.env);
    return c.json({ success: true, expired });
  } catch (error) {
    console.error('Expire pending Razorpay orders error:', error);
    return c.json({ success: false, error: 'Cleanup failed' }, 500);
  }
}

router.get('/expire-pending-orders', expireHandler);
router.post('/expire-pending-orders', expireHandler);

export default router;
