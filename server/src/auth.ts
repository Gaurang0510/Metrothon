import { createHash, createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request } from 'express';

// A public Vercel preview must not be able to claim a shared production database.
export function requiresEnvPasscode(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL) || process.env.VERCEL_ENV === 'production';
}

export function adminPasscode(): string | undefined {
  return process.env.ADMIN_PASSCODE?.trim() || undefined;
}

export function demoAdminPasscode(): string | undefined {
  return process.env.DEMO_ADMIN_PASSCODE?.trim() || undefined;
}

// Sessions from first-run setup cannot be reused on an environment-managed server.
// Changing the environment passcode also invalidates the previous sessions.
export function adminSessionHash(token: string): string {
  const passcode = adminPasscode();
  const hash = passcode ? createHmac('sha256', passcode) : createHash('sha256');
  return hash.update(token).digest('hex');
}

export function demoAdminSessionHash(token: string): string {
  const passcode = demoAdminPasscode();
  const hash = passcode ? createHmac('sha256', `demo:${passcode}`) : createHash('sha256');
  return hash.update(token).digest('hex');
}

export function requestIp(req: Request): string {
  if (process.env.VERCEL) {
    const ip = req.get('x-vercel-forwarded-for')?.trim();
    if (ip && isIP(ip)) return ip;
  }
  return req.socket.remoteAddress ?? 'unknown';
}

export function requestDeviceId(req: Request): string {
  const header = req.get('x-device-id')?.trim();
  if (header && /^[a-zA-Z0-9_-]{8,64}$/.test(header)) return header;
  const bodyId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
  if (bodyId && /^[a-zA-Z0-9_-]{8,64}$/.test(bodyId)) return bodyId;
  return '';
}

export function captainOtpMode(): 'sms_gateway' | 'preview' | null {
  if (process.env.SMS_WEBHOOK_URL?.trim()) return 'sms_gateway';
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production') {
    return null;
  }
  return process.env.ALLOW_PREVIEW_OTP === 'true' ? 'preview' : null;
}
