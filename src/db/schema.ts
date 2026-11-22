import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Reader'),
  role: text('role').notNull().default('user'),
  preferredLang: text('preferred_lang').notNull().default('id'),
  backupPreferenceMode: text('backup_preference_mode').notNull().default('default_global'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const comics = pgTable('comics', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  titleEn: text('title_en').notNull().default(''),
  synopsis: text('synopsis').notNull(),
  synopsisEn: text('synopsis_en').notNull().default(''),
  genre: text('genre').notNull().default('Misteri'),
  coverImageUrl: text('cover_image_url').notNull().default(''),
  authorUid: text('author_uid').notNull(),
  authorName: text('author_name').notNull().default('Studio InkFrame'),
  status: text('status').notNull().default('published'),
  allowUserStoryFork: boolean('allow_user_story_fork').notNull().default(true),
  initialStateJson: text('initial_state_json').notNull().default('{}'),
  customizationJson: text('customization_json').notNull().default('{}'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const pages = pgTable('pages', {
  id: serial('id').primaryKey(),
  comicId: integer('comic_id')
    .references(() => comics.id, { onDelete: 'cascade' })
    .notNull(),
  pageNumber: integer('page_number').notNull(),
  chapterTitle: text('chapter_title').notNull().default('Bab 1'),
  layoutType: text('layout_type').notNull().default('split-2'),
  panelsJson: text('panels_json').notNull().default('[]'),
  textBoxesJson: text('text_boxes_json').notNull().default('[]'),
  eduBlocksJson: text('edu_blocks_json').notNull().default('[]'),
  transitionStyle: text('transition_style').notNull().default('curl-classic'),
  choicesJson: text('choices_json').notNull().default('[]'),
  isEnding: boolean('is_ending').notNull().default(false),
  endingLabel: text('ending_label').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

export const userStoryForks = pgTable('user_story_forks', {
  id: serial('id').primaryKey(),
  comicId: integer('comic_id')
    .references(() => comics.id, { onDelete: 'cascade' })
    .notNull(),
  parentPageNumber: integer('parent_page_number').notNull(),
  authorUid: text('author_uid').notNull(),
  authorName: text('author_name').notNull().default('Pemain'),
  playerPrompt: text('player_prompt').notNull(),
  branchTitle: text('branch_title').notNull(),
  panelsJson: text('panels_json').notNull().default('[]'),
  choicesJson: text('choices_json').notNull().default('[]'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const playSessions = pgTable('play_sessions', {
  id: serial('id').primaryKey(),
  comicId: integer('comic_id')
    .references(() => comics.id, { onDelete: 'cascade' })
    .notNull(),
  userUid: text('user_uid').notNull(),
  currentPageNumber: integer('current_page_number').notNull().default(1),
  variablesJson: text('variables_json').notNull().default('{}'),
  historyJson: text('history_json').notNull().default('[]'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const dbProviderConfigs = pgTable('db_provider_configs', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  providerType: text('provider_type').notNull(),
  connectionMode: text('connection_mode').notNull().default('drizzle_pg_pool'),
  hostMasked: text('host_masked').notNull().default(''),
  envVarRef: text('env_var_ref').notNull().default('SQL_HOST'),
  isActive: boolean('is_active').notNull().default(false),
  lastHealthStatus: text('last_health_status').notNull().default('configured'),
  lastLatencyMs: integer('last_latency_ms').notNull().default(0),
  configMetaJson: text('config_meta_json').notNull().default('{}'),
  lastCheckedAt: timestamp('last_checked_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUid: text('actor_uid').notNull(),
  actorEmail: text('actor_email').notNull().default(''),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull().default(''),
  detail: text('detail').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

export const systemSettings = pgTable('system_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  valueJson: text('value_json').notNull(),
  updatedByUid: text('updated_by_uid').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const backupTargets = pgTable('backup_targets', {
  id: serial('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  scope: text('scope').notNull().default('global'),
  provider: text('provider').notNull(),
  name: text('name').notNull(),
  configPublicJson: text('config_public_json').notNull().default('{}'),
  credentialsEncrypted: text('credentials_encrypted').notNull().default(''),
  credentialsHash: text('credentials_hash').notNull().default(''),
  isDefault: boolean('is_default').notNull().default(false),
  lastStatus: text('last_status').notNull().default('configured'),
  lastTestedAt: timestamp('last_tested_at'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const googleDriveBindings = pgTable('google_drive_bindings', {
  id: serial('id').primaryKey(),
  ownerUid: text('owner_uid').notNull(),
  scope: text('scope').notNull().default('global'),
  bindMode: text('bind_mode').notNull().default('separate_account'),
  boundEmail: text('bound_email').notNull(),
  visibilityMode: text('visibility_mode').notNull().default('hidden_appdata'),
  folderId: text('folder_id').notNull().default(''),
  tokenEncrypted: text('token_encrypted').notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const backupSnapshots = pgTable('backup_snapshots', {
  id: serial('id').primaryKey(),
  targetId: integer('target_id')
    .references(() => backupTargets.id, { onDelete: 'cascade' })
    .notNull(),
  ownerUid: text('owner_uid').notNull(),
  comicId: integer('comic_id'),
  fileName: text('file_name').notNull(),
  remoteObjectKey: text('remote_object_key').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  checksumSha256: text('checksum_sha256').notNull().default(''),
  status: text('status').notNull().default('completed'),
  payloadFallback: text('payload_fallback').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

export const bookRatings = pgTable('book_ratings', {
  id: serial('id').primaryKey(),
  comicId: integer('comic_id')
    .references(() => comics.id, { onDelete: 'cascade' })
    .notNull(),
  userUid: text('user_uid').notNull(),
  userName: text('user_name').notNull().default('Pembaca'),
  userRole: text('user_role').notNull().default('user'),
  rating: integer('rating').notNull().default(5),
  reviewText: text('review_text').notNull().default(''),
  status: text('status').notNull().default('approved'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const ratingReplies = pgTable('rating_replies', {
  id: serial('id').primaryKey(),
  ratingId: integer('rating_id')
    .references(() => bookRatings.id, { onDelete: 'cascade' })
    .notNull(),
  comicId: integer('comic_id')
    .references(() => comics.id, { onDelete: 'cascade' })
    .notNull(),
  parentReplyId: integer('parent_reply_id'),
  authorUid: text('author_uid').notNull(),
  authorName: text('author_name').notNull().default('Pembaca'),
  authorRole: text('author_role').notNull().default('user'),
  body: text('body').notNull(),
  status: text('status').notNull().default('approved'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const blogPosts = pgTable('blog_posts', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  category: text('category').notNull().default('Berita'),
  coverImageUrl: text('cover_image_url').notNull().default(''),
  excerpt: text('excerpt').notNull().default(''),
  contentHtml: text('content_html').notNull().default(''),
  authorUid: text('author_uid').notNull(),
  authorName: text('author_name').notNull().default('Redaksi InkFrame'),
  authorRole: text('author_role').notNull().default('admin'),
  status: text('status').notNull().default('published'),
  viewsCount: integer('views_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const blogComments = pgTable('blog_comments', {
  id: serial('id').primaryKey(),
  postId: integer('post_id')
    .references(() => blogPosts.id, { onDelete: 'cascade' })
    .notNull(),
  parentCommentId: integer('parent_comment_id'),
  authorUid: text('author_uid').notNull(),
  authorName: text('author_name').notNull().default('Pembaca'),
  authorRole: text('author_role').notNull().default('user'),
  body: text('body').notNull(),
  status: text('status').notNull().default('approved'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const developerRequests = pgTable('developer_requests', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid').notNull(),
  userEmail: text('user_email').notNull().default(''),
  userName: text('user_name').notNull().default('Reader'),
  reason: text('reason').notNull(),
  portfolioNote: text('portfolio_note').notNull().default(''),
  status: text('status').notNull().default('pending'),
  reviewerUid: text('reviewer_uid').notNull().default(''),
  reviewNote: text('review_note').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const userBookmarks = pgTable('user_bookmarks', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid').notNull(),
  comicId: integer('comic_id')
    .references(() => comics.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const userGamification = pgTable('user_gamification', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid').notNull().unique(),
  xp: integer('xp').notNull().default(0),
  level: integer('level').notNull().default(1),
  pagesRead: integer('pages_read').notNull().default(0),
  quizzesSolved: integer('quizzes_solved').notNull().default(0),
  forksCreated: integer('forks_created').notNull().default(0),
  booksCompleted: integer('books_completed').notNull().default(0),
  streakDays: integer('streak_days').notNull().default(1),
  badgesJson: text('badges_json').notNull().default('[]'),
  weeklyActivityJson: text('weekly_activity_json').notNull().default('[]'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const solvedEduBlocks = pgTable('solved_edu_blocks', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid').notNull(),
  comicId: integer('comic_id')
    .references(() => comics.id, { onDelete: 'cascade' })
    .notNull(),
  pageNumber: integer('page_number').notNull(),
  blockId: text('block_id').notNull(),
  xpAwarded: integer('xp_awarded').notNull().default(20),
  createdAt: timestamp('created_at').defaultNow(),
});

export const cdnAssets = pgTable('cdn_assets', {
  id: serial('id').primaryKey(),
  assetKey: text('asset_key').notNull().unique(),
  ownerUid: text('owner_uid').notNull(),
  provider: text('provider').notNull().default('local'),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull().default('image/png'),
  sizeBytes: integer('size_bytes').notNull().default(0),
  remoteKey: text('remote_key').notNull().default(''),
  driveFileId: text('drive_file_id').notNull().default(''),
  publicUrl: text('public_url').notNull().default(''),
  proxyUrl: text('proxy_url').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

export const comicsRelations = relations(comics, ({ many }) => ({
  pages: many(pages),
  forks: many(userStoryForks),
  sessions: many(playSessions),
  ratings: many(bookRatings),
}));

export const pagesRelations = relations(pages, ({ one }) => ({
  comic: one(comics, {
    fields: [pages.comicId],
    references: [comics.id],
  }),
}));

export const userStoryForksRelations = relations(userStoryForks, ({ one }) => ({
  comic: one(comics, {
    fields: [userStoryForks.comicId],
    references: [comics.id],
  }),
}));

export const playSessionsRelations = relations(playSessions, ({ one }) => ({
  comic: one(comics, {
    fields: [playSessions.comicId],
    references: [comics.id],
  }),
}));

export const backupSnapshotsRelations = relations(backupSnapshots, ({ one }) => ({
  target: one(backupTargets, {
    fields: [backupSnapshots.targetId],
    references: [backupTargets.id],
  }),
}));

export const bookRatingsRelations = relations(bookRatings, ({ one, many }) => ({
  comic: one(comics, {
    fields: [bookRatings.comicId],
    references: [comics.id],
  }),
  replies: many(ratingReplies),
}));

export const ratingRepliesRelations = relations(ratingReplies, ({ one }) => ({
  rating: one(bookRatings, {
    fields: [ratingReplies.ratingId],
    references: [bookRatings.id],
  }),
}));

export const blogPostsRelations = relations(blogPosts, ({ many }) => ({
  comments: many(blogComments),
}));

export const blogCommentsRelations = relations(blogComments, ({ one }) => ({
  post: one(blogPosts, {
    fields: [blogComments.postId],
    references: [blogPosts.id],
  }),
}));
