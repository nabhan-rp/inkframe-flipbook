import type {
  DbDriverMode,
  RuntimeConfigSnapshot,
  RuntimeMode,
  StorageDriverMode,
} from '../types/comic';

export interface DeclarativeRuntimeOverrides {
  runtimeMode?: RuntimeMode;
  dbDriver?: DbDriverMode;
  storageDriver?: StorageDriverMode;
  originApiBase?: string;
  ownerAdminEmail?: string;
}

const VALID_RUNTIME_MODES: RuntimeMode[] = ['auto', 'standalone', 'proxy'];
const VALID_DB_DRIVERS: DbDriverMode[] = ['auto', 'postgres', 'd1', 'sqlite', 'local'];
const VALID_STORAGE_DRIVERS: StorageDriverMode[] = ['auto', 'r2', 's3', 'gcs', 'gdrive', 'local'];

export function normalizeRuntimeMode(value?: string | null): RuntimeMode {
  const v = String(value || '').trim().toLowerCase() as RuntimeMode;
  return VALID_RUNTIME_MODES.includes(v) ? v : 'auto';
}

export function normalizeDbDriver(value?: string | null): DbDriverMode {
  const v = String(value || '').trim().toLowerCase() as DbDriverMode;
  return VALID_DB_DRIVERS.includes(v) ? v : 'auto';
}

export function normalizeStorageDriver(value?: string | null): StorageDriverMode {
  const v = String(value || '').trim().toLowerCase() as StorageDriverMode;
  return VALID_STORAGE_DRIVERS.includes(v) ? v : 'auto';
}

export function maskOriginUrl(raw?: string): string {
  if (!raw || !raw.trim()) return '';
  try {
    const parsed = new URL(raw.trim());
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '(invalid-url)';
  }
}

export function resolveRuntimeConfig(params: {
  platform: RuntimeConfigSnapshot['platform'];
  envMap?: Record<string, string | undefined>;
  fileOverrides?: DeclarativeRuntimeOverrides | null;
  adminOverrides?: DeclarativeRuntimeOverrides | null;
  d1Bound?: boolean;
  r2Bound?: boolean;
  kvBound?: boolean;
  usingLocalFallback?: boolean;
  configFileDetected?: boolean;
}): RuntimeConfigSnapshot {
  const env = params.envMap || {};
  const file = params.fileOverrides || {};
  const admin = params.adminOverrides || {};

  // Precedence: Environment Variables -> Config File -> Admin UI Overrides -> auto
  const runtimeMode = normalizeRuntimeMode(
    env.RUNTIME_MODE || file.runtimeMode || admin.runtimeMode || 'auto',
  );
  const dbDriver = normalizeDbDriver(
    env.DB_DRIVER || file.dbDriver || admin.dbDriver || 'auto',
  );
  const storageDriver = normalizeStorageDriver(
    env.STORAGE_DRIVER || file.storageDriver || admin.storageDriver || 'auto',
  );

  const originApiBase = (env.ORIGIN_API_BASE || file.originApiBase || admin.originApiBase || '').trim();
  const hasOriginProxy = Boolean(originApiBase);
  const ownerAdminEmail = (
    env.OWNER_ADMIN_EMAIL ||
    file.ownerAdminEmail ||
    admin.ownerAdminEmail ||
    'rohmanrudiyanto.1974@gmail.com'
  ).trim();

  const postgresConfigured = Boolean(
    env.DATABASE_URL || env.SQL_HOST || env.EXTERNAL_PG_HOST,
  );
  const s3Configured = Boolean(
    env.R2_ENDPOINT || env.S3_BUCKET || env.AWS_S3_BUCKET,
  );
  const d1Bound = Boolean(params.d1Bound);
  const r2Bound = Boolean(params.r2Bound);
  const kvBound = Boolean(params.kvBound);

  let activeRuntimeMode: RuntimeConfigSnapshot['activeRuntimeMode'] = 'full-server';
  if (params.platform === 'cloudflare-workers' || params.platform === 'netlify-functions') {
    if (runtimeMode === 'proxy' || (runtimeMode === 'auto' && hasOriginProxy)) {
      activeRuntimeMode = 'proxy';
    } else {
      activeRuntimeMode = 'standalone';
    }
  } else if (runtimeMode === 'proxy' && hasOriginProxy) {
    activeRuntimeMode = 'proxy';
  } else if (runtimeMode === 'standalone') {
    activeRuntimeMode = 'standalone';
  }

  let activeDbDriver: RuntimeConfigSnapshot['activeDbDriver'] = 'local';
  if (dbDriver === 'd1' || (dbDriver === 'auto' && d1Bound)) {
    activeDbDriver = 'd1';
  } else if (
    dbDriver === 'postgres' ||
    (dbDriver === 'auto' && postgresConfigured && !params.usingLocalFallback)
  ) {
    activeDbDriver = 'postgres';
  } else if (dbDriver === 'sqlite') {
    activeDbDriver = 'sqlite';
  } else {
    activeDbDriver = 'local';
  }

  let activeStorageDriver: RuntimeConfigSnapshot['activeStorageDriver'] = 'local';
  if (storageDriver === 'r2' || (storageDriver === 'auto' && r2Bound)) {
    activeStorageDriver = 'r2';
  } else if (storageDriver === 's3' || (storageDriver === 'auto' && s3Configured)) {
    activeStorageDriver = 's3';
  } else if (storageDriver === 'gcs') {
    activeStorageDriver = 'gcs';
  } else if (storageDriver === 'gdrive') {
    activeStorageDriver = 'gdrive';
  } else {
    activeStorageDriver = 'local';
  }

  const configPrecedence: string[] = [];
  if (env.RUNTIME_MODE || env.DB_DRIVER || env.STORAGE_DRIVER || env.ORIGIN_API_BASE) {
    configPrecedence.push('Environment Variables');
  }
  if (params.configFileDetected) {
    configPrecedence.push('inkframe.config.json');
  }
  if (admin.runtimeMode || admin.dbDriver || admin.storageDriver) {
    configPrecedence.push('Admin Console Override');
  }
  if (configPrecedence.length === 0) {
    configPrecedence.push('Auto-Detection Default');
  }

  return {
    platform: params.platform,
    runtimeMode,
    activeRuntimeMode,
    dbDriver,
    activeDbDriver,
    storageDriver,
    activeStorageDriver,
    authMode: 'firebase',
    hasOriginProxy,
    originApiBaseMasked: maskOriginUrl(originApiBase),
    d1Bound,
    r2Bound,
    kvBound,
    postgresConfigured,
    s3Configured,
    configFileDetected: Boolean(params.configFileDetected),
    ownerAdminEmail,
    configPrecedence,
  };
}
