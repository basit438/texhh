import { eq } from 'drizzle-orm';
import { getDb } from '../db';
import { users, type OrderStatus } from '../db/schema';
import type { Env } from '../types/env';

/**
 * Resend transactional email over plain `fetch`.
 *
 * The Node SDK is replaced by the REST API; Resend's idempotency key protects
 * against route/webhook retry duplicates exactly as it did before.
 */

type EmailTag = { name: string; value: string };

export interface EmailPayload {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
  tags?: EmailTag[];
}

export interface EmailUser {
  _id?: string;
  id?: string;
  name: string;
  email: string;
}

export interface EmailShippingAddress {
  fullName: string;
  street: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;
  phone: string;
}

export interface EmailOrderItem {
  product: string;
  itemType: 'product' | 'component';
  name: string;
  price: number;
  quantity: number;
  image: string;
}

/** Accepts both a Drizzle order row and the serialized order sent to clients. */
export interface EmailOrder {
  _id?: string;
  id?: string;
  orderNumber: string;
  userId?: string;
  user?: EmailUser | string | null;
  items: EmailOrderItem[];
  shippingAddress: EmailShippingAddress;
  totalAmount: number;
  trackingNumber?: string | null;
  carrier?: string | null;
  estimatedDelivery?: string | Date | null;
}

const STORE_NAME = 'TechChasers';
const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const encoder = new TextEncoder();

interface MailConfig {
  apiKey: string;
  from: string;
  replyTo?: string;
}

function configuredMail(env: Env): MailConfig | null {
  const apiKey = env.RESEND_API_KEY;
  const from = env.RESEND_FROM;

  if (!apiKey || !from) return null;

  return { apiKey, from, replyTo: env.RESEND_REPLY_TO };
}

function getStoreUrl(env: Env): string {
  const configured = env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '');
  if (configured) return configured;

  return 'http://localhost:3000';
}

function escapeHtml(value: string | number | undefined | null): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function money(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value);
}

function orderId(order: EmailOrder): string {
  return order._id ?? order.id ?? order.orderNumber;
}

function orderUrl(env: Env, order: EmailOrder): string {
  return `${getStoreUrl(env)}/account/orders/${orderId(order)}`;
}

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

async function eventKey(type: string, value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return `${type}/${toHex(new Uint8Array(digest)).slice(0, 20)}`;
}

function emailLayout(preview: string, body: string): string {
  return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
  <body style="margin:0;background:#f5f5f3;color:#171717;font-family:Arial,Helvetica,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preview)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f5f3;padding:32px 12px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#ffffff;border:1px solid #e8e8e4;">
          <tr><td style="padding:28px 32px 20px;border-bottom:1px solid #e8e8e4;">
            <div style="font-size:21px;font-weight:800;letter-spacing:-.5px;">${STORE_NAME}</div>
          </td></tr>
          <tr><td style="padding:30px 32px;">${body}</td></tr>
          <tr><td style="padding:20px 32px;color:#666;font-size:12px;border-top:1px solid #e8e8e4;">
            Need help? Reply to this email and include your order number.
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

function orderSummary(order: EmailOrder): string {
  const rows = order.items
    .map(
      (item) => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #ededeb;vertical-align:top;">${escapeHtml(item.name)}<br><span style="font-size:13px;color:#666;">Qty ${item.quantity}</span></td>
      <td align="right" style="padding:10px 0;border-bottom:1px solid #ededeb;vertical-align:top;font-weight:600;white-space:nowrap;">${money(item.price * item.quantity)}</td>
    </tr>`,
    )
    .join('');

  const address = order.shippingAddress;
  return `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:14px;margin:22px 0;">
      <tr><td colspan="2" style="font-weight:700;padding-bottom:6px;">Order items</td></tr>
      ${rows}
      <tr><td style="padding-top:14px;font-weight:700;">Total</td><td align="right" style="padding-top:14px;font-weight:800;font-size:16px;">${money(order.totalAmount)}</td></tr>
    </table>
    <div style="margin-top:24px;padding:16px;background:#f7f7f5;font-size:14px;line-height:1.5;">
      <strong>Shipping to</strong><br>
      ${escapeHtml(address.fullName)}<br>
      ${escapeHtml(address.street)}, ${escapeHtml(address.city)}<br>
      ${escapeHtml(address.state)} ${escapeHtml(address.zipCode)}, ${escapeHtml(address.country)}<br>
      ${escapeHtml(address.phone)}
    </div>`;
}

function orderButton(env: Env, order: EmailOrder, label = 'View order'): string {
  return `<p style="margin:26px 0 0;"><a href="${escapeHtml(orderUrl(env, order))}" style="display:inline-block;background:#171717;color:#fff;text-decoration:none;padding:12px 18px;font-weight:700;font-size:14px;">${escapeHtml(label)}</a></p>`;
}

async function customerFor(
  env: Env,
  order: EmailOrder,
): Promise<{ name: string; email: string } | null> {
  const embedded = order.user && typeof order.user === 'object' ? order.user : null;
  if (embedded?.email) return { name: embedded.name, email: embedded.email };

  const userId =
    typeof order.user === 'string' ? order.user : (order.userId ?? embedded?.id ?? embedded?._id);
  if (!userId) return null;

  const rows = await getDb(env.DB)
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const user = rows[0];
  return user ? { name: user.name, email: user.email } : null;
}

export interface SendEmailResult {
  sent: boolean;
  error?: string;
}

/**
 * Sends email without ever breaking checkout or order-management operations.
 */
export async function sendEmailDetailed(env: Env, payload: EmailPayload): Promise<SendEmailResult> {
  const config = configuredMail(env);
  if (!config) {
    console.warn('Email skipped: set RESEND_API_KEY and RESEND_FROM');
    return { sent: false, error: 'Email service is not configured' };
  }

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': payload.idempotencyKey,
      },
      body: JSON.stringify({
        from: config.from,
        to: payload.to,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
        ...(config.replyTo ? { reply_to: config.replyTo } : {}),
        ...(payload.tags ? { tags: payload.tags } : {}),
      }),
    });

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      const reason = body?.message || `HTTP ${response.status}`;
      console.error('Resend email failed:', reason);
      return { sent: false, error: reason };
    }

    return { sent: true };
  } catch (error) {
    console.error('Resend email failed:', error);
    return {
      sent: false,
      error: error instanceof Error ? error.message : 'Email delivery error',
    };
  }
}

export async function sendEmail(env: Env, payload: EmailPayload): Promise<boolean> {
  const result = await sendEmailDetailed(env, payload);
  return result.sent;
}

export async function sendVerificationEmail(
  env: Env,
  user: { _id?: string; id?: string; name: string; email: string },
  token: string,
): Promise<SendEmailResult> {
  const verifyUrl = `${getStoreUrl(env)}/auth/verify-email?token=${encodeURIComponent(token)}`;
  const firstName = user.name.trim().split(/\s+/)[0] || 'there';

  return sendEmailDetailed(env, {
    to: user.email,
    subject: `Verify your ${STORE_NAME} email address`,
    idempotencyKey: await eventKey('verify-email', `${user.email}:${token.slice(0, 16)}`),
    text: `Hi ${firstName},\n\nThanks for signing up at ${STORE_NAME}. Please verify your email address by opening this link (valid for 24 hours):\n\n${verifyUrl}\n\nIf you did not create an account, you can safely ignore this email.`,
    html: emailLayout(
      `Verify your ${STORE_NAME} email address`,
      `
      <h1 style="font-size:26px;letter-spacing:-.5px;margin:0 0 12px;">Verify your email, ${escapeHtml(firstName)}.</h1>
      <p style="font-size:16px;line-height:1.55;margin:0 0 16px;color:#333;">Thanks for creating a ${STORE_NAME} account. Click the button below to verify your email address and activate your account.</p>
      <p style="margin:24px 0;"><a href="${escapeHtml(verifyUrl)}" style="display:inline-block;background:#171717;color:#fff;text-decoration:none;padding:13px 22px;font-weight:700;font-size:14px;border-radius:999px;">Verify email address</a></p>
      <p style="font-size:13px;line-height:1.55;margin:20px 0 0;color:#666;">This link expires in 24 hours. If the button does not work, paste this URL into your browser:<br><a href="${escapeHtml(verifyUrl)}" style="color:#171717;word-break:break-all;">${escapeHtml(verifyUrl)}</a></p>
      <p style="font-size:12px;line-height:1.5;margin:18px 0 0;color:#888;">If you didn&rsquo;t sign up for ${STORE_NAME}, you can safely ignore this email.</p>`,
    ),
    tags: [{ name: 'category', value: 'email_verification' }],
  });
}

export async function sendWelcomeEmail(
  env: Env,
  user: { _id?: string; id?: string; name: string; email: string },
): Promise<boolean> {
  const accountUrl = `${getStoreUrl(env)}/account`;
  const firstName = user.name.trim().split(/\s+/)[0] || 'there';
  const userId = user._id ?? user.id ?? user.email;

  return sendEmail(env, {
    to: user.email,
    subject: `Welcome to ${STORE_NAME}`,
    idempotencyKey: await eventKey('welcome-user', userId),
    text: `Hi ${firstName}, welcome to ${STORE_NAME}. Your account is ready: ${accountUrl}`,
    html: emailLayout(
      `Welcome to ${STORE_NAME}`,
      `
      <h1 style="font-size:26px;letter-spacing:-.5px;margin:0 0 12px;">Welcome, ${escapeHtml(firstName)}.</h1>
      <p style="font-size:16px;line-height:1.55;margin:0;color:#333;">Your ${STORE_NAME} account is ready. Browse the catalogue whenever you are ready.</p>
      <p style="margin:26px 0 0;"><a href="${escapeHtml(accountUrl)}" style="display:inline-block;background:#171717;color:#fff;text-decoration:none;padding:12px 18px;font-weight:700;font-size:14px;">My account</a></p>`,
    ),
    tags: [{ name: 'category', value: 'welcome' }],
  });
}

/** Send confirmation + internal alert for COD and bank-transfer orders. */
export async function sendOrderReceivedEmails(env: Env, order: EmailOrder): Promise<void> {
  try {
    const [customer] = await Promise.all([
      customerFor(env, order),
      sendAdminNewOrderEmail(env, order, 'New order received'),
    ]);
    if (!customer) return;

    const greeting = customer.name.trim().split(/\s+/)[0] || 'there';
    await sendEmail(env, {
      to: customer.email,
      subject: `Order ${order.orderNumber} received`,
      idempotencyKey: await eventKey('order-received', orderId(order)),
      text: `Hi ${greeting}, we received order ${order.orderNumber}. Total: ${money(order.totalAmount)}. View it: ${orderUrl(env, order)}`,
      html: emailLayout(
        `Order ${order.orderNumber} received`,
        `
        <h1 style="font-size:26px;letter-spacing:-.5px;margin:0 0 12px;">We received your order.</h1>
        <p style="font-size:16px;line-height:1.55;margin:0;color:#333;">Hi ${escapeHtml(greeting)}, your order <strong>${escapeHtml(order.orderNumber)}</strong> is now with our team.</p>
        ${orderSummary(order)}
        ${orderButton(env, order)}`,
      ),
      tags: [
        { name: 'category', value: 'order_received' },
        { name: 'order_number', value: order.orderNumber },
      ],
    });
  } catch (error) {
    console.error('Order-received email failed:', error);
  }
}

/** Send confirmation + internal alert only after a Razorpay payment is confirmed. */
export async function sendPaidOrderEmails(env: Env, order: EmailOrder): Promise<void> {
  try {
    const [customer] = await Promise.all([
      customerFor(env, order),
      sendAdminNewOrderEmail(env, order, 'New paid order'),
    ]);
    if (!customer) return;

    const greeting = customer.name.trim().split(/\s+/)[0] || 'there';
    await sendEmail(env, {
      to: customer.email,
      subject: `Payment received — order ${order.orderNumber}`,
      idempotencyKey: await eventKey('order-paid', orderId(order)),
      text: `Hi ${greeting}, payment for order ${order.orderNumber} is confirmed. Total: ${money(order.totalAmount)}. View it: ${orderUrl(env, order)}`,
      html: emailLayout(
        `Payment received for ${order.orderNumber}`,
        `
        <h1 style="font-size:26px;letter-spacing:-.5px;margin:0 0 12px;">Payment received.</h1>
        <p style="font-size:16px;line-height:1.55;margin:0;color:#333;">Hi ${escapeHtml(greeting)}, payment for order <strong>${escapeHtml(order.orderNumber)}</strong> is confirmed. We will send tracking details once it ships.</p>
        ${orderSummary(order)}
        ${orderButton(env, order)}`,
      ),
      tags: [
        { name: 'category', value: 'order_paid' },
        { name: 'order_number', value: order.orderNumber },
      ],
    });
  } catch (error) {
    console.error('Paid-order email failed:', error);
  }
}

export async function sendOrderPaymentReceivedEmail(env: Env, order: EmailOrder): Promise<void> {
  try {
    const customer = await customerFor(env, order);
    if (!customer) return;

    const greeting = customer.name.trim().split(/\s+/)[0] || 'there';
    await sendEmail(env, {
      to: customer.email,
      subject: `Payment received — order ${order.orderNumber}`,
      idempotencyKey: await eventKey('manual-payment-received', orderId(order)),
      text: `Hi ${greeting}, payment for order ${order.orderNumber} is confirmed. Total: ${money(order.totalAmount)}. View it: ${orderUrl(env, order)}`,
      html: emailLayout(
        `Payment received for ${order.orderNumber}`,
        `
        <h1 style="font-size:26px;letter-spacing:-.5px;margin:0 0 12px;">Payment received.</h1>
        <p style="font-size:16px;line-height:1.55;margin:0;color:#333;">Hi ${escapeHtml(greeting)}, payment for order <strong>${escapeHtml(order.orderNumber)}</strong> is confirmed.</p>
        ${orderSummary(order)}
        ${orderButton(env, order)}`,
      ),
      tags: [
        { name: 'category', value: 'payment_received' },
        { name: 'order_number', value: order.orderNumber },
      ],
    });
  } catch (error) {
    console.error('Payment-received email failed:', error);
  }
}

export async function sendOrderStatusEmail(
  env: Env,
  order: EmailOrder,
  status: OrderStatus,
): Promise<void> {
  try {
    const customer = await customerFor(env, order);
    if (!customer) return;

    const greeting = customer.name.trim().split(/\s+/)[0] || 'there';
    let subject: string;
    let message: string;
    let extra = '';
    let event = `order-${status}`;

    if (status === 'shipped') {
      subject = `Order ${order.orderNumber} is on its way`;
      message = `Hi ${greeting}, your order is on its way.`;
      const tracking = [order.carrier, order.trackingNumber].filter(Boolean).join(' · ');
      if (tracking) {
        extra = `<p style="font-size:15px;line-height:1.55;margin:18px 0 0;color:#333;"><strong>Tracking:</strong> ${escapeHtml(tracking)}</p>`;
      }
      if (order.estimatedDelivery) {
        extra += `<p style="font-size:15px;line-height:1.55;margin:8px 0 0;color:#333;"><strong>Estimated delivery:</strong> ${escapeHtml(new Date(order.estimatedDelivery).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }))}</p>`;
      }
      event += `/${order.trackingNumber || 'no-tracking'}/${order.carrier || 'no-carrier'}/${order.estimatedDelivery ? new Date(order.estimatedDelivery).toISOString() : 'no-date'}`;
    } else if (status === 'delivered') {
      subject = `Order ${order.orderNumber} delivered`;
      message = `Hi ${greeting}, your order has been marked as delivered. Enjoy your new gear.`;
    } else if (status === 'cancelled') {
      subject = `Order ${order.orderNumber} cancelled`;
      message = `Hi ${greeting}, your order has been cancelled. If you need help, reply to this email.`;
    } else {
      return;
    }

    await sendEmail(env, {
      to: customer.email,
      subject,
      idempotencyKey: await eventKey(event, orderId(order)),
      text: `${message} View your order: ${orderUrl(env, order)}`,
      html: emailLayout(
        subject,
        `
        <h1 style="font-size:26px;letter-spacing:-.5px;margin:0 0 12px;">${escapeHtml(subject)}</h1>
        <p style="font-size:16px;line-height:1.55;margin:0;color:#333;">${escapeHtml(message)}</p>
        ${extra}
        ${orderButton(env, order)}`,
      ),
      tags: [
        { name: 'category', value: `order_${status}` },
        { name: 'order_number', value: order.orderNumber },
      ],
    });
  } catch (error) {
    console.error(`Order-${status} email failed:`, error);
  }
}

async function sendAdminNewOrderEmail(
  env: Env,
  order: EmailOrder,
  heading: string,
): Promise<boolean> {
  const recipient = env.RESEND_ORDER_NOTIFICATION_EMAIL;
  if (!recipient) return false;

  const orderAdminUrl = `${getStoreUrl(env)}/admin/orders/${orderId(order)}`;
  return sendEmail(env, {
    to: recipient,
    subject: `${heading}: ${order.orderNumber} (${money(order.totalAmount)})`,
    idempotencyKey: await eventKey('admin-order-alert', `${orderId(order)}/${heading}`),
    text: `${heading}: ${order.orderNumber}. Total ${money(order.totalAmount)}. Open: ${orderAdminUrl}`,
    html: emailLayout(
      `${heading}: ${order.orderNumber}`,
      `
      <h1 style="font-size:24px;letter-spacing:-.5px;margin:0 0 12px;">${escapeHtml(heading)}</h1>
      <p style="font-size:16px;line-height:1.55;margin:0;color:#333;"><strong>${escapeHtml(order.orderNumber)}</strong> · ${escapeHtml(money(order.totalAmount))}</p>
      ${orderSummary(order)}
      <p style="margin:26px 0 0;"><a href="${escapeHtml(orderAdminUrl)}" style="display:inline-block;background:#171717;color:#fff;text-decoration:none;padding:12px 18px;font-weight:700;font-size:14px;">Open order</a></p>`,
    ),
    tags: [
      { name: 'category', value: 'admin_order_alert' },
      { name: 'order_number', value: order.orderNumber },
    ],
  });
}
