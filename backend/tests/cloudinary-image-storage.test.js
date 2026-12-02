import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

process.env.IMAGE_STORAGE_PROVIDER = 'cloudinary';
process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = 'test-api-key';
process.env.CLOUDINARY_API_SECRET = 'test-api-secret';

const { deleteImage, keyFromUrl, saveImage, uploadDir } =
  await import('../src/storage/imageStorage.js');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function expectedSignature(form) {
  const params = ['public_id', 'timestamp']
    .map((key) => [key, form.get(key)])
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
  return crypto.createHash('sha1').update(`${params}test-api-secret`).digest('hex');
}

test('uploads a verified image to Cloudinary with a signed request', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.cloudinary.com/v1_1/test-cloud/image/upload');
    assert.equal(options.method, 'POST');
    const form = options.body;
    assert.equal(form.get('api_key'), 'test-api-key');
    assert.equal(form.get('signature'), expectedSignature(form));
    assert.match(form.get('public_id'), /^[a-f0-9]{32}$/);
    assert.equal(form.get('file').type, 'image/png');
    return new Response(
      JSON.stringify({
        public_id: form.get('public_id'),
        secure_url: `https://res.cloudinary.com/test-cloud/image/upload/v1234567890/${form.get('public_id')}.png`,
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  };

  const saved = await saveImage(PNG, 'png');
  assert.match(saved.url, /^https:\/\/res\.cloudinary\.com\/test-cloud\/image\/upload\//);
  assert.equal(keyFromUrl(saved.url), saved.key);
});

test('deletes only an image belonging to the configured Cloudinary account', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const key = 'a'.repeat(32);
  const url = `https://res.cloudinary.com/test-cloud/image/upload/v1234567890/${key}.jpg`;

  assert.equal(keyFromUrl(url), key);
  assert.equal(
    keyFromUrl(`https://res.cloudinary.com/other-cloud/image/upload/v1234567890/${key}.jpg`),
    null
  );
  assert.equal(keyFromUrl(`https://example.com/image/upload/v1234567890/${key}.jpg`), null);

  globalThis.fetch = async (requestUrl, options) => {
    assert.equal(requestUrl, 'https://api.cloudinary.com/v1_1/test-cloud/image/destroy');
    const form = options.body;
    assert.equal(form.get('public_id'), key);
    assert.equal(form.get('signature'), expectedSignature(form));
    return new Response(JSON.stringify({ result: 'ok' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  await deleteImage(key);
});

test('deletes legacy local images when Cloudinary is the active provider', async () => {
  const key = `${crypto.randomBytes(16).toString('hex')}.jpg`;
  const filePath = path.join(uploadDir(), key);
  await fs.mkdir(uploadDir(), { recursive: true });
  await fs.writeFile(filePath, 'legacy image');

  try {
    await deleteImage(key);
    await assert.rejects(fs.access(filePath), { code: 'ENOENT' });
  } finally {
    await fs.rm(filePath, { force: true });
  }
});

test('surfaces Cloudinary upload failures without storing a success-shaped URL', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: { message: 'account unavailable' } }), {
      status: 503,
      headers: { 'content-type': 'application/json' },
    });
  await assert.rejects(saveImage(PNG, 'png'), /Cloudinary upload failed with status 503/);
});
