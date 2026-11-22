import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { GoogleDriveVisibilityMode } from '../types/comic.ts';

export function assertSafeRemoteUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Endpoint harus menggunakan protokol https:// atau http://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '169.254.169.254' ||
    host.endsWith('.internal') ||
    host.endsWith('.local') ||
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
  ) {
    throw new Error('Host loopback atau IP privat tidak diizinkan demi keamanan.');
  }
  return parsed;
}

// ============================================================================
// 1. LOCAL / INTERNAL VAULT STORAGE (Confined FS + Cloud SQL fallback)
// ============================================================================
const LOCAL_VAULT_ROOT = path.resolve(process.cwd(), 'backups');

export function writeLocalVaultFile(scopeFolder: string, fileName: string, buffer: Buffer): string {
  const safeFolder = scopeFolder.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
  const targetDir = path.resolve(LOCAL_VAULT_ROOT, safeFolder);
  if (!targetDir.startsWith(LOCAL_VAULT_ROOT + path.sep)) {
    throw new Error('Jalur folder backup lokal tidak valid.');
  }
  fs.mkdirSync(targetDir, { recursive: true });
  const targetFile = path.resolve(targetDir, safeName);
  if (!targetFile.startsWith(targetDir + path.sep)) {
    throw new Error('Nama berkas backup lokal tidak valid.');
  }
  fs.writeFileSync(targetFile, buffer);
  return `${safeFolder}/${safeName}`;
}

export function readLocalVaultFile(relativeKey: string): Buffer | null {
  const targetFile = path.resolve(LOCAL_VAULT_ROOT, relativeKey);
  if (!targetFile.startsWith(LOCAL_VAULT_ROOT + path.sep)) {
    return null;
  }
  if (!fs.existsSync(targetFile)) return null;
  return fs.readFileSync(targetFile);
}

// ============================================================================
// 2. AWS S3 & S3-COMPATIBLE (R2, MinIO, DO Spaces, Wasabi) via Native SigV4
// ============================================================================
export interface S3Creds {
  accessKeyId: string;
  secretAccessKey: string;
}

export interface S3PublicConfig {
  bucket: string;
  region?: string;
  endpoint?: string;
  prefix?: string;
  forcePathStyle?: boolean;
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function signS3Request(params: {
  method: string;
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string;
  contentType?: string;
}): Record<string, string> {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const service = 's3';

  const signedHeadersMap: Record<string, string> = {
    host: params.url.host,
    'x-amz-content-sha256': params.payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    signedHeadersMap['content-type'] = params.contentType;
  }

  const headerKeys = Object.keys(signedHeadersMap).sort();
  const canonicalHeaders = headerKeys.map((k) => `${k}:${signedHeadersMap[k]}\n`).join('');
  const signedHeaders = headerKeys.join(';');

  const queryPairs: Array<[string, string]> = [];
  params.url.searchParams.forEach((v, k) => queryPairs.push([encodeURIComponent(k), encodeURIComponent(v)]));
  queryPairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const canonicalQuery = queryPairs.map(([k, v]) => `${k}=${v}`).join('&');

  const canonicalRequest = [
    params.method.toUpperCase(),
    params.url.pathname || '/',
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    crypto.createHash('sha256').update(canonicalRequest, 'utf8').digest('hex'),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  return {
    ...signedHeadersMap,
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

function buildS3Url(cfg: S3PublicConfig, objectKey?: string, query?: Record<string, string>): URL {
  const bucket = cfg.bucket.trim();
  const region = (cfg.region || 'us-east-1').trim();
  if (!bucket) throw new Error('Nama Bucket S3 wajib diisi.');

  let baseUrl: URL;
  if (cfg.endpoint?.trim()) {
    baseUrl = assertSafeRemoteUrl(cfg.endpoint.trim());
  } else {
    baseUrl = new URL(`https://s3.${region}.amazonaws.com`);
  }

  const usePathStyle = cfg.forcePathStyle !== false || Boolean(cfg.endpoint?.trim());
  const cleanKey = objectKey ? objectKey.replace(/^\/+/, '') : '';

  let target: URL;
  if (usePathStyle) {
    const basePath = baseUrl.pathname.replace(/\/+$/, '');
    target = new URL(baseUrl.origin);
    target.pathname = cleanKey ? `${basePath}/${bucket}/${cleanKey}` : `${basePath}/${bucket}`;
  } else {
    target = new URL(`https://${bucket}.${baseUrl.host}`);
    target.pathname = cleanKey ? `/${cleanKey}` : '/';
  }

  if (query) {
    for (const [k, v] of Object.entries(query)) {
      target.searchParams.set(k, v);
    }
  }
  return target;
}

export async function testS3Connection(cfg: S3PublicConfig, creds: S3Creds): Promise<string> {
  const url = buildS3Url(cfg, undefined, { 'list-type': '2', 'max-keys': '1' });
  const emptyHash = crypto.createHash('sha256').update('').digest('hex');
  const headers = signS3Request({
    method: 'GET',
    url,
    region: cfg.region || 'us-east-1',
    accessKeyId: creds.accessKeyId,
    secretAccessKey: creds.secretAccessKey,
    payloadHash: emptyHash,
  });

  const res = await fetch(url, { method: 'GET', headers });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`S3 HTTP ${res.status}: ${body.slice(0, 180)}`);
  }
  return `connected (${cfg.bucket})`;
}

export async function uploadBufferToS3(
  cfg: S3PublicConfig,
  creds: S3Creds,
  objectKey: string,
  buffer: Buffer,
  contentType = 'application/vnd.inkframe.flipbook+zip',
): Promise<string> {
  const url = buildS3Url(cfg, objectKey);
  const payloadHash = crypto.createHash('sha256').update(buffer).digest('hex');
  const headers = signS3Request({
    method: 'PUT',
    url,
    region: cfg.region || 'us-east-1',
    accessKeyId: creds.accessKeyId,
    secretAccessKey: creds.secretAccessKey,
    payloadHash,
    contentType,
  });

  const res = await fetch(url, { method: 'PUT', headers, body: new Uint8Array(buffer) });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Upload S3 gagal (HTTP ${res.status}): ${body.slice(0, 180)}`);
  }
  return objectKey;
}

export async function uploadToS3(
  cfg: S3PublicConfig,
  creds: S3Creds,
  objectKey: string,
  buffer: Buffer,
): Promise<string> {
  return uploadBufferToS3(cfg, creds, objectKey, buffer, 'application/vnd.inkframe.flipbook+zip');
}

export async function downloadFromS3(cfg: S3PublicConfig, creds: S3Creds, objectKey: string): Promise<Buffer> {
  const url = buildS3Url(cfg, objectKey);
  const emptyHash = crypto.createHash('sha256').update('').digest('hex');
  const headers = signS3Request({
    method: 'GET',
    url,
    region: cfg.region || 'us-east-1',
    accessKeyId: creds.accessKeyId,
    secretAccessKey: creds.secretAccessKey,
    payloadHash: emptyHash,
  });

  const res = await fetch(url, { method: 'GET', headers });
  if (!res.ok) {
    throw new Error(`Unduh S3 gagal (HTTP ${res.status}).`);
  }
  return Buffer.from(await res.arrayBuffer());
}

// ============================================================================
// 3. GOOGLE CLOUD STORAGE (GCS) via Service Account JWT + JSON API
// ============================================================================
export interface GcsCreds {
  serviceAccountJson: string;
}

export interface GcsPublicConfig {
  bucket: string;
  prefix?: string;
}

async function getGcsAccessToken(serviceAccountJson: string): Promise<string> {
  const sa = JSON.parse(serviceAccountJson) as {
    client_email?: string;
    private_key?: string;
    token_uri?: string;
  };
  if (!sa.client_email || !sa.private_key) {
    throw new Error('JSON Service Account GCS wajib memuat client_email dan private_key.');
  }
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/devstorage.read_write',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    }),
  ).toString('base64url');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const sig = signer.sign(sa.private_key, 'base64url');
  const assertion = `${header}.${claim}.${sig}`;

  const tokenRes = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const tokenJson = (await tokenRes.json()) as { access_token?: string; error_description?: string };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || 'Gagal mendapatkan token akses GCS.');
  }
  return tokenJson.access_token;
}

export async function testGcsConnection(cfg: GcsPublicConfig, creds: GcsCreds): Promise<string> {
  const token = await getGcsAccessToken(creds.serviceAccountJson);
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(cfg.bucket)}/o?maxResults=1`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GCS HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }
  return `connected (${cfg.bucket})`;
}

export async function uploadBufferToGcs(
  cfg: GcsPublicConfig,
  creds: GcsCreds,
  objectKey: string,
  buffer: Buffer,
  contentType = 'application/vnd.inkframe.flipbook+zip',
): Promise<string> {
  const token = await getGcsAccessToken(creds.serviceAccountJson);
  const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(cfg.bucket)}/o?uploadType=media&name=${encodeURIComponent(objectKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': contentType,
    },
    body: new Uint8Array(buffer),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Upload GCS gagal (HTTP ${res.status}): ${errText.slice(0, 180)}`);
  }
  return objectKey;
}

export async function uploadToGcs(
  cfg: GcsPublicConfig,
  creds: GcsCreds,
  objectKey: string,
  buffer: Buffer,
): Promise<string> {
  return uploadBufferToGcs(cfg, creds, objectKey, buffer, 'application/vnd.inkframe.flipbook+zip');
}

export async function downloadFromGcs(
  cfg: GcsPublicConfig,
  creds: GcsCreds,
  objectKey: string,
): Promise<Buffer> {
  const token = await getGcsAccessToken(creds.serviceAccountJson);
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(cfg.bucket)}/o/${encodeURIComponent(objectKey)}?alt=media`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    throw new Error(`Unduh GCS gagal (HTTP ${res.status}).`);
  }
  return Buffer.from(await res.arrayBuffer());
}

// ============================================================================
// 4. GOOGLE DRIVE API (Backup + Public CDN Auto-Permission)
// ============================================================================
const MYDRIVE_BACKUP_FOLDER = 'InkFrame Backups';
const MYDRIVE_CDN_FOLDER = 'InkFrame CDN Media';

async function ensureMyDriveFolder(
  accessToken: string,
  folderName = MYDRIVE_BACKUP_FOLDER,
): Promise<string> {
  const q = encodeURIComponent(
    `name = '${folderName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
  );
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?spaces=drive&q=${q}&fields=files(id,name)`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!listRes.ok) {
    const errText = await listRes.text();
    throw new Error(`Google Drive folder check gagal (HTTP ${listRes.status}): ${errText.slice(0, 180)}`);
  }
  const listJson = (await listRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (listJson.files && listJson.files.length > 0) {
    return listJson.files[0].id;
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const createJson = (await createRes.json()) as { id?: string };
  if (!createRes.ok || !createJson.id) {
    throw new Error(`Gagal membuat folder ${folderName} di My Drive.`);
  }
  return createJson.id;
}

export async function ensureGoogleDrivePublicPermission(
  accessToken: string,
  fileId: string,
): Promise<boolean> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
        allowFileDiscovery: false,
      }),
    },
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal mengaktifkan share link public Google Drive (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }
  return true;
}

export async function testGoogleDriveConnection(
  accessToken: string,
  visibilityMode: GoogleDriveVisibilityMode,
): Promise<{ status: string; folderId: string }> {
  if (visibilityMode === 'hidden_appdata') {
    const res = await fetch(
      'https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&pageSize=1&fields=files(id,name)',
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Drive AppData HTTP ${res.status}: ${err.slice(0, 160)}`);
    }
    return { status: 'connected (appDataFolder hidden)', folderId: 'appDataFolder' };
  }

  const folderId = await ensureMyDriveFolder(accessToken, MYDRIVE_BACKUP_FOLDER);
  return { status: 'connected (My Drive InkFrame Backups)', folderId };
}

export async function uploadToGoogleDrive(params: {
  accessToken: string;
  visibilityMode: GoogleDriveVisibilityMode;
  existingFolderId?: string;
  fileName: string;
  buffer: Buffer;
}): Promise<{ fileId: string; folderId: string }> {
  const parentId =
    params.visibilityMode === 'hidden_appdata'
      ? 'appDataFolder'
      : params.existingFolderId || (await ensureMyDriveFolder(params.accessToken, MYDRIVE_BACKUP_FOLDER));

  const boundary = `inkframe_${crypto.randomBytes(8).toString('hex')}`;
  const metadata = JSON.stringify({
    name: params.fileName,
    parents: [parentId],
    mimeType: 'application/octet-stream',
  });

  const prefix = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
    'utf8',
  );
  const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([prefix, params.buffer, suffix]);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: new Uint8Array(body),
    },
  );
  const json = (await res.json()) as { id?: string; error?: { message?: string } };
  if (!res.ok || !json.id) {
    throw new Error(json.error?.message || `Upload Google Drive gagal (HTTP ${res.status}).`);
  }
  return { fileId: json.id, folderId: parentId };
}

export async function uploadMediaToGoogleDrive(params: {
  accessToken: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  makePublic?: boolean;
}): Promise<{
  fileId: string;
  folderId: string;
  publicViewUrl: string;
  webContentLink?: string;
  publicPermissionSet: boolean;
}> {
  const parentId = await ensureMyDriveFolder(params.accessToken, MYDRIVE_CDN_FOLDER);
  const boundary = `inkframe_cdn_${crypto.randomBytes(8).toString('hex')}`;
  const safeMime = params.mimeType || 'application/octet-stream';
  const metadata = JSON.stringify({
    name: params.fileName,
    parents: [parentId],
    mimeType: safeMime,
  });

  const prefix = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${safeMime}\r\n\r\n`,
    'utf8',
  );
  const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([prefix, params.buffer, suffix]);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webContentLink,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: new Uint8Array(body),
    },
  );
  const json = (await res.json()) as {
    id?: string;
    webContentLink?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.id) {
    throw new Error(json.error?.message || `Upload media Google Drive CDN gagal (HTTP ${res.status}).`);
  }

  let publicPermissionSet = false;
  if (params.makePublic !== false) {
    publicPermissionSet = await ensureGoogleDrivePublicPermission(params.accessToken, json.id);
  }

  return {
    fileId: json.id,
    folderId: parentId,
    publicViewUrl: `https://drive.google.com/uc?export=view&id=${encodeURIComponent(json.id)}`,
    webContentLink: json.webContentLink,
    publicPermissionSet,
  };
}

export async function listGoogleDriveBackups(
  accessToken: string,
  visibilityMode: GoogleDriveVisibilityMode,
  folderId?: string,
) {
  const spaceParam = visibilityMode === 'hidden_appdata' ? 'appDataFolder' : 'drive';
  const q =
    visibilityMode === 'hidden_appdata'
      ? ''
      : `&q=${encodeURIComponent(`'${folderId || (await ensureMyDriveFolder(accessToken))}' in parents and trashed = false`)}`;

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?spaces=${spaceParam}${q}&orderBy=modifiedTime desc&pageSize=25&fields=files(id,name,size,modifiedTime)`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const json = (await res.json()) as {
    files?: Array<{ id: string; name: string; size?: string; modifiedTime?: string }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(json.error?.message || `List Google Drive gagal (HTTP ${res.status}).`);
  }
  return json.files || [];
}

export async function downloadFromGoogleDrive(accessToken: string, fileId: string): Promise<Buffer> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) {
    throw new Error(`Unduh Google Drive gagal (HTTP ${res.status}).`);
  }
  return Buffer.from(await res.arrayBuffer());
}

export async function downloadPublicGoogleDriveFile(
  fileId: string,
  accessToken?: string,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const cleanId = fileId.trim();
  if (!cleanId) {
    throw new Error('File ID Google Drive kosong.');
  }

  if (accessToken) {
    const authRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?alt=media`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (authRes.ok) {
      return {
        buffer: Buffer.from(await authRes.arrayBuffer()),
        mimeType: authRes.headers.get('content-type') || 'application/octet-stream',
      };
    }
  }

  const publicUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(cleanId)}`;
  const res = await fetch(publicUrl, { redirect: 'follow' });
  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  if (!res.ok || contentType.includes('text/html')) {
    const err = new Error(`Akses publik Google Drive gagal atau terkena batas kuota (HTTP ${res.status}).`) as Error & {
      status?: number;
    };
    err.status = res.status === 403 || res.status === 429 ? res.status : 502;
    throw err;
  }
  return {
    buffer: Buffer.from(await res.arrayBuffer()),
    mimeType: contentType,
  };
}
