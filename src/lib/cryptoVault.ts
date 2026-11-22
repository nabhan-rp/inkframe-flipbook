import crypto from 'node:crypto';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

function getMasterKey(): Buffer {
  const envSecret = process.env.BACKUP_ENCRYPTION_KEY?.trim();
  const seedMaterial =
    envSecret && envSecret.length >= 16
      ? envSecret
      : [
          process.env.SQL_PASSWORD || 'inkframe-preview-vault',
          process.env.SQL_DB_NAME || 'inkframe',
          firebaseConfig.projectId,
          'inkframe-aes256-gcm-v1',
        ].join(':');

  return crypto.createHash('sha256').update(seedMaterial, 'utf8').digest();
}

export function encryptSecretJson(payload: Record<string, unknown>): {
  encrypted: string;
  hash: string;
} {
  const plaintext = JSON.stringify(payload);
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const encrypted = `${iv.toString('base64url')}.${authTag.toString('base64url')}.${ciphertext.toString('base64url')}`;
  const hash = crypto
    .createHmac('sha256', key)
    .update(plaintext, 'utf8')
    .digest('hex');

  return { encrypted, hash };
}

export function decryptSecretJson<T = Record<string, unknown>>(encrypted: string): T | null {
  if (!encrypted || !encrypted.includes('.')) return null;
  const parts = encrypted.split('.');
  if (parts.length !== 3) return null;

  try {
    const [ivB64, tagB64, dataB64] = parts;
    const key = getMasterKey();
    const iv = Buffer.from(ivB64, 'base64url');
    const authTag = Buffer.from(tagB64, 'base64url');
    const data = Buffer.from(dataB64, 'base64url');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    return JSON.parse(plaintext) as T;
  } catch (err) {
    console.error('Vault decryption error:', err);
    return null;
  }
}

export function sha256Buffer(buf: Buffer | Uint8Array): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
