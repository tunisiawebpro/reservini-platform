import 'dotenv/config';

const nodeEnv = process.env.NODE_ENV ?? 'development';
const databaseUrl = process.env.DATABASE_URL ?? '';
const appOrigin =
  process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000';
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
const imageStorageProvider = process.env.IMAGE_STORAGE_PROVIDER ?? 'local';
const cloudinaryCloudName = process.env.CLOUDINARY_CLOUD_NAME ?? '';
const cloudinaryApiKey = process.env.CLOUDINARY_API_KEY ?? '';
const cloudinaryApiSecret = process.env.CLOUDINARY_API_SECRET ?? '';
const smtpUser = process.env.SMTP_USER ?? '';
const smtpPass = (process.env.SMTP_PASS ?? '').replace(/\s/g, '');
const emailFrom = process.env.EMAIL_FROM || (smtpUser ? `Reservini <${smtpUser}>` : '');
const smtpPort = Number(process.env.SMTP_PORT ?? 587);
const vapidPublicKey = process.env.VAPID_PUBLIC_KEY ?? '';
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY ?? '';
const vapidSubject = process.env.VAPID_SUBJECT ?? '';
const vapidValues = [vapidPublicKey, vapidPrivateKey, vapidSubject];
const vapidConfigured = vapidValues.every(Boolean);

if (!Number.isSafeInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error('TRUST_PROXY_HOPS must be a non-negative integer');
}

if (vapidValues.some(Boolean) && !vapidConfigured) {
  throw new Error('VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT must be set together');
}

if (vapidSubject && !/^(?:mailto:\S+@\S+|https:\/\/\S+)$/i.test(vapidSubject)) {
  throw new Error('VAPID_SUBJECT must be a mailto: address or an https:// URL');
}

if (nodeEnv === 'test' && !/_test(\?.*)?$/.test(databaseUrl)) {
  throw new Error(
    'Refusing to run in test mode: DATABASE_URL must point to a database whose name ends with _test'
  );
}

if (!['local', 'cloudinary'].includes(imageStorageProvider)) {
  throw new Error('IMAGE_STORAGE_PROVIDER must be "local" or "cloudinary"');
}

if (
  imageStorageProvider === 'cloudinary' &&
  (!cloudinaryCloudName || !cloudinaryApiKey || !cloudinaryApiSecret)
) {
  throw new Error(
    'Cloudinary image storage requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET'
  );
}

if (imageStorageProvider === 'cloudinary' && !/^[a-zA-Z0-9_-]+$/.test(cloudinaryCloudName)) {
  throw new Error('CLOUDINARY_CLOUD_NAME contains unsupported characters');
}

export const env = {
  nodeEnv,
  port: Number(process.env.PORT ?? 3000),
  databaseUrl,
  appOrigin,
  trustProxyHops,
  imageStorageProvider,
  cloudinary: {
    cloudName: cloudinaryCloudName,
    apiKey: cloudinaryApiKey,
    apiSecret: cloudinaryApiSecret,
  },
  email: {
    smtpHost: process.env.SMTP_HOST ?? 'smtp.gmail.com',
    smtpPort,
    smtpUser,
    smtpPass,
    from: emailFrom,
  },
  webPush: {
    enabled: vapidConfigured,
    publicKey: vapidPublicKey,
    privateKey: vapidPrivateKey,
    subject: vapidSubject,
  },
  // A comma separated list of browser origins that may call the API. The
  // first entry stays the canonical origin used for CSRF origin checks.
  allowedOrigins: (process.env.APP_ORIGINS ?? appOrigin)
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS ?? 12),
  loginRateLimit: Number(process.env.LOGIN_RATE_LIMIT ?? 10),
  uploadDir: process.env.UPLOAD_DIR ?? 'uploads',
  orderRateLimit: Number(process.env.ORDER_RATE_LIMIT ?? 30),
  logLevel: process.env.LOG_LEVEL ?? undefined,
};
