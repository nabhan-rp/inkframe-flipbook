export type UserRole = 'admin' | 'developer' | 'user';
export type AppLang = 'id' | 'en';
export type PageLayoutType = 'single' | 'split-2' | 'grid-3' | 'comic-4' | 'grid-6' | 'custom-dnd';
export type AspectRatioOption = '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '9:16' | '16:9' | '21:9';
export type GemmaModelVariant = 'gemma-3-4b-it' | 'gemma-3-27b-it';

export type BackupProviderType = 'local' | 'r2' | 's3' | 's3_compatible' | 'gcs' | 'google_drive';
export type BackupScopeMode = 'global' | 'developer_custom';
export type DeveloperBackupPreference = 'default_global' | 'custom_dev';
export type GoogleDriveVisibilityMode = 'hidden_appdata' | 'visible_mydrive';
export type GoogleDriveBindMode = 'same_as_login' | 'separate_account';

export type RuntimeMode = 'auto' | 'standalone' | 'proxy';
export type DbDriverMode = 'auto' | 'postgres' | 'd1' | 'sqlite' | 'local';
export type StorageDriverMode = 'auto' | 'r2' | 's3' | 'gcs' | 'gdrive' | 'local';

export interface RuntimeConfigSnapshot {
  platform: 'node-express' | 'cloud-run' | 'cloudflare-workers' | 'netlify-functions' | 'vercel';
  runtimeMode: RuntimeMode;
  activeRuntimeMode: 'standalone' | 'proxy' | 'full-server';
  dbDriver: DbDriverMode;
  activeDbDriver: 'postgres' | 'd1' | 'sqlite' | 'local';
  storageDriver: StorageDriverMode;
  activeStorageDriver: 'r2' | 's3' | 'gcs' | 'gdrive' | 'local';
  authMode: 'firebase';
  hasOriginProxy: boolean;
  originApiBaseMasked: string;
  d1Bound: boolean;
  r2Bound: boolean;
  kvBound?: boolean;
  postgresConfigured: boolean;
  s3Configured: boolean;
  configFileDetected: boolean;
  ownerAdminEmail: string;
  configPrecedence: string[];
}

export type TransitionStyle = 'curl-classic' | 'fade-cinematic' | 'zoom-focus' | 'slide-snap';
export type BacksoundPreset =
  | 'none'
  | 'batavia-noir'
  | 'sky-adventure'
  | 'stem-focus'
  | 'playful-sd'
  | 'custom-url';
export type ClickSfxPreset = 'paper-crisp' | 'wood-tap' | 'chime-soft' | 'arcade-pop' | 'silent';
export type BookPublishPolicy = 'direct_publish' | 'moderation_first' | 'admin_only';
export type BlogCreatePolicy = 'admin_only' | 'admin_dev' | 'moderation_first' | 'all_logged_in';
export type CommentPolicy = 'open_logged_in' | 'moderation_first' | 'admin_dev_only' | 'disabled';

export interface SystemCapabilities {
  aiMasterEnabled: boolean;
  aiDocSummaryEnabled: boolean;
  effectiveDocAiEnabled: boolean;
  bookPublishPolicy: BookPublishPolicy;
  blogCreatePolicy: BlogCreatePolicy;
  commentPolicy: CommentPolicy;
}

export interface BookCustomization {
  coverColor: string;
  spineColor: string;
  accentColor: string;
  paperColor: string;
  textColor: string;
  fontTheme: 'editorial' | 'modern-sans' | 'playful-edu';
  backsoundPreset: BacksoundPreset;
  backsoundUrl?: string;
  backsoundVolume?: number;
  clickSfx: ClickSfxPreset;
  transitionStyle: TransitionStyle;
}

export interface PageTextBox {
  id: string;
  x: number;
  y: number;
  width: number;
  htmlContent: string;
  bgColor?: string;
  textColor?: string;
  borderStyle?: 'solid' | 'dashed' | 'none';
  align?: 'left' | 'center' | 'right';
}

export type EduBlockType = 'math' | 'quiz' | 'coding_sd';
export type CodingCommandBlock = 'MAJU' | 'BELOK_KANAN' | 'BELOK_KIRI' | 'ULANGI_2X' | 'LOMPAT';

export interface PageEduBlock {
  id: string;
  type: EduBlockType;
  title: string;
  difficulty: 'dasar' | 'lanjutan';
  xpReward: number;
  // Math operation fields
  formula?: string;
  operationMode?: 'arithmetic' | 'algebra' | 'geometry' | 'calculus';
  promptText?: string;
  expectedAnswer?: string;
  steps?: string[];
  unit?: string;
  // Quiz fields
  question?: string;
  quizMode?: 'multiple_choice' | 'numeric_input';
  options?: string[];
  correctIndex?: number;
  correctAnswerText?: string;
  explanation?: string;
  // Elementary Coding SD fields
  storyMission?: string;
  gridSize?: number;
  startPos?: { x: number; y: number };
  goalPos?: { x: number; y: number };
  obstacles?: Array<{ x: number; y: number }>;
  availableBlocks?: CodingCommandBlock[];
  maxBlocks?: number;
  solutionHint?: string;
}

export interface ComicPanel {
  id: string;
  caption: string;
  captionEn?: string;
  speaker?: string;
  dialogue?: string;
  dialogueEn?: string;
  imageUrl?: string;
  aspectRatio?: AspectRatioOption;
  sceneTheme?: 'clocktower' | 'archive' | 'alley' | 'sky-dock' | 'glider' | 'custom';
  moodColor?: string;
  hotspotHint?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

export interface ComicChoice {
  id: string;
  label: string;
  labelEn?: string;
  targetPageNumber: number;
  effectVar?: string;
  effectDelta?: number;
  requiredVar?: string;
  requiredMin?: number;
}

export interface ComicPageData {
  id?: number;
  comicId?: number;
  pageNumber: number;
  chapterTitle: string;
  layoutType: PageLayoutType;
  panels: ComicPanel[];
  textBoxes?: PageTextBox[];
  eduBlocks?: PageEduBlock[];
  transitionStyle?: TransitionStyle;
  choices: ComicChoice[];
  isEnding: boolean;
  endingLabel?: string;
}

export interface UserStoryForkData {
  id: number;
  comicId: number;
  parentPageNumber: number;
  authorUid: string;
  authorName: string;
  playerPrompt: string;
  branchTitle: string;
  panels: ComicPanel[];
  choices: ComicChoice[];
  createdAt?: string;
}

export interface ComicBookData {
  id: number;
  slug: string;
  title: string;
  titleEn: string;
  synopsis: string;
  synopsisEn: string;
  genre: string;
  coverImageUrl: string;
  authorUid: string;
  authorName: string;
  status: 'draft' | 'pending_review' | 'published' | 'archived' | 'rejected';
  allowUserStoryFork: boolean;
  initialState: Record<string, number>;
  customization?: BookCustomization;
  avgRating?: number;
  ratingCount?: number;
  pages?: ComicPageData[];
  forks?: UserStoryForkData[];
  pageCount?: number;
  forkCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface DbUserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  preferredLang: AppLang;
  backupPreferenceMode?: DeveloperBackupPreference;
  createdAt?: string;
}

export interface DbProviderProfile {
  id: number;
  name: string;
  providerType:
    | 'cloudsql_postgres'
    | 'external_postgres'
    | 'cloudflare_d1'
    | 'sqlite_local'
    | 'firebase_firestore'
    | 'prisma_accelerate';
  connectionMode: string;
  hostMasked: string;
  envVarRef: string;
  isActive: boolean;
  lastHealthStatus: string;
  lastLatencyMs: number;
  configMeta: Record<string, string | boolean | number>;
  lastCheckedAt?: string;
}

export interface AuditLogEntry {
  id: number;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: string;
  createdAt?: string;
}

export interface BackupTargetConfig {
  id: number;
  ownerUid: string;
  scope: BackupScopeMode;
  provider: BackupProviderType;
  name: string;
  configPublic: {
    bucket?: string;
    region?: string;
    endpoint?: string;
    prefix?: string;
    forcePathStyle?: boolean;
    localSubdir?: string;
    driveVisibilityMode?: GoogleDriveVisibilityMode;
    boundEmail?: string;
    projectId?: string;
  };
  hasCredentials: boolean;
  credentialsHashPreview: string;
  isDefault: boolean;
  lastStatus: string;
  lastTestedAt?: string;
  createdAt?: string;
}

export interface GoogleDriveBindingInfo {
  id: number;
  ownerUid: string;
  scope: BackupScopeMode;
  bindMode: GoogleDriveBindMode;
  boundEmail: string;
  visibilityMode: GoogleDriveVisibilityMode;
  folderId: string;
  tokenHashPreview: string;
  expiresAt?: string;
  isExpired: boolean;
  updatedAt?: string;
}

export interface BackupSnapshotEntry {
  id: number;
  targetId: number;
  targetName?: string;
  provider?: BackupProviderType;
  scope?: BackupScopeMode;
  ownerUid: string;
  comicId: number | null;
  comicTitle?: string;
  fileName: string;
  remoteObjectKey: string;
  sizeBytes: number;
  checksumSha256: string;
  status: string;
  createdAt?: string;
}

export interface RatingReplyEntry {
  id: number;
  ratingId: number;
  comicId: number;
  parentReplyId: number | null;
  authorUid: string;
  authorName: string;
  authorRole: UserRole;
  body: string;
  status: 'approved' | 'pending_moderation' | 'hidden';
  createdAt: string;
}

export interface BookRatingEntry {
  id: number;
  comicId: number;
  userUid: string;
  userName: string;
  userRole: UserRole;
  rating: number;
  reviewText: string;
  status: 'approved' | 'pending_moderation' | 'hidden';
  replies: RatingReplyEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface BlogCommentEntry {
  id: number;
  postId: number;
  parentCommentId: number | null;
  authorUid: string;
  authorName: string;
  authorRole: UserRole;
  body: string;
  status: 'approved' | 'pending_moderation' | 'hidden';
  createdAt: string;
}

export interface BlogPostEntry {
  id: number;
  slug: string;
  title: string;
  category: string;
  coverImageUrl: string;
  excerpt: string;
  contentHtml: string;
  authorUid: string;
  authorName: string;
  authorRole: UserRole;
  status: 'published' | 'pending_review' | 'draft' | 'rejected';
  viewsCount: number;
  commentCount?: number;
  comments?: BlogCommentEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface DeveloperAccessRequest {
  id: number;
  userUid: string;
  userEmail: string;
  userName: string;
  reason: string;
  portfolioNote: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewerUid?: string;
  reviewNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserBookmarkEntry {
  id: number;
  userUid: string;
  comicId: number;
  createdAt: string;
}

export interface WeeklyActivityPoint {
  date: string;
  label: string;
  pagesRead: number;
  xpEarned: number;
}

export interface UserGamificationStats {
  userUid: string;
  displayName: string;
  xp: number;
  level: number;
  pagesRead: number;
  quizzesSolved: number;
  forksCreated: number;
  booksCompleted: number;
  streakDays: number;
  badges: string[];
  weeklyActivity: WeeklyActivityPoint[];
  updatedAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userUid: string;
  displayName: string;
  role: UserRole;
  xp: number;
  level: number;
  pagesRead: number;
  quizzesSolved: number;
  booksCompleted: number;
  streakDays: number;
  badges: string[];
}

export interface CdnAssetEntry {
  id: number;
  assetKey: string;
  ownerUid: string;
  provider: BackupProviderType;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  remoteKey: string;
  driveFileId: string;
  publicUrl: string;
  proxyUrl: string;
  createdAt: string;
}
