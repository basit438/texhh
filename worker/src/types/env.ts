/**
 * Bindings and secrets for the TechChasers API worker.
 *
 * Everything the API needs is passed in per request — there is no module-scope
 * `process.env` on Workers, so nothing here may be read at import time.
 */
export interface Env {
  DB: D1Database;

  JWT_SECRET: string;
  CRON_SECRET?: string;

  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;

  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;

  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;

  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  RESEND_REPLY_TO?: string;
  RESEND_ORDER_NOTIFICATION_EMAIL?: string;

  NEXT_PUBLIC_APP_URL?: string;
  ALLOWED_ORIGINS?: string;
  ENVIRONMENT?: string;
}

export interface JWTPayload {
  userId: string;
  email: string;
  role: 'admin' | 'customer';
}

export type AppVariables = {
  user: JWTPayload | null;
};

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};
