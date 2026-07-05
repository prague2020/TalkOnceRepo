import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, decimal } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  displayName: text("display_name").notNull(),
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  isAnonymous: boolean("is_anonymous").default(true).notNull(),
  avatarColor: text("avatar_color").notNull(),
  publicKey: text("public_key"),
  qpAddress: text("qp_address"),
  equippedNftId: varchar("equipped_nft_id"),
  isVip: boolean("is_vip").default(false).notNull(),
  lastSeen: timestamp("last_seen").defaultNow(),
  isOnline: boolean("is_online").default(false),
  lastSeenVisibility: varchar("last_seen_visibility", { length: 20 }).default("everyone"),
  readReceiptsEnabled: boolean("read_receipts_enabled").default(true),
  isBanned: boolean("is_banned").default(false).notNull(), // Suspended for moderation violations
  createdAt: timestamp("created_at").defaultNow(),
});

export const groups = pgTable("groups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  creatorId: varchar("creator_id").notNull().references(() => users.id),
  avatarColor: text("avatar_color").notNull(),
  isChannelMode: boolean("is_channel_mode").default(false).notNull(), // Only admins can post
  joinFee: decimal("join_fee", { precision: 18, scale: 2 }).default("0.00").notNull(), // QP cost to join
  createdAt: timestamp("created_at").defaultNow(),
});

export const groupMembers = pgTable("group_members", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  groupId: varchar("group_id").notNull().references(() => groups.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  isAdmin: boolean("is_admin").default(false).notNull(),
  isMuted: boolean("is_muted").default(false).notNull(), // Can't send messages
  isBanned: boolean("is_banned").default(false).notNull(), // Kicked out
  joinedAt: timestamp("joined_at").defaultNow(),
});

// Group encryption keys: each member gets the group AES key encrypted with their ML-KEM public key
export const groupKeys = pgTable("group_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  groupId: varchar("group_id").notNull().references(() => groups.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  encryptedKey: text("encrypted_key").notNull(), // AES key encrypted for this member's ML-KEM public key
  createdAt: timestamp("created_at").defaultNow(),
});

export const conversations = pgTable("conversations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  user1Id: varchar("user1_id").references(() => users.id),
  user2Id: varchar("user2_id").references(() => users.id),
  isGroup: boolean("is_group").default(false).notNull(),
  groupId: varchar("group_id").references(() => groups.id),
  pinnedMessageId: varchar("pinned_message_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const messages = pgTable("messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  conversationId: varchar("conversation_id").notNull().references(() => conversations.id),
  senderId: varchar("sender_id").notNull().references(() => users.id),
  content: text("content"),
  senderCopy: text("sender_copy"),
  imageUrl: text("image_url"),
  isRead: boolean("is_read").default(false),
  isEphemeral: boolean("is_ephemeral").default(false).notNull(),
  timerSeconds: integer("timer_seconds"),
  expiresAt: timestamp("expires_at"),
  replyToMessageId: varchar("reply_to_message_id"),
  editedAt: timestamp("edited_at"),
  messageType: text("message_type").default("text").notNull(), // text, image, audio, file
  fileName: text("file_name"),
  fileSize: integer("file_size"),
  fileMimeType: text("file_mime_type"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const messageReactions = pgTable("message_reactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  messageId: varchar("message_id").notNull().references(() => messages.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  emoji: text("emoji").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const payments = pgTable("payments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  fromUserId: varchar("from_user_id").notNull().references(() => users.id),
  toUserId: varchar("to_user_id").notNull().references(() => users.id),
  amount: integer("amount").notNull(),
  currency: text("currency").notNull().default("usd"),
  status: text("status").notNull().default("pending"),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const friendRequests = pgTable("friend_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  senderId: varchar("sender_id").notNull().references(() => users.id),
  receiverId: varchar("receiver_id").notNull().references(() => users.id),
  status: text("status").notNull().default("pending"), // pending, accepted, declined
  createdAt: timestamp("created_at").defaultNow(),
});

export const wallets = pgTable("wallets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().unique().references(() => users.id),
  balance: decimal("balance", { precision: 18, scale: 2 }).notNull().default("0.00"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const qpTransactions = pgTable("qp_transactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  fromUserId: varchar("from_user_id").references(() => users.id),
  toUserId: varchar("to_user_id").references(() => users.id),
  amount: decimal("amount", { precision: 18, scale: 2 }).notNull(),
  type: text("type").notNull(), // "load", "send", "receive"
  blockHash: text("block_hash").notNull(),
  previousHash: text("previous_hash"),
  nonce: integer("nonce").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const nftProfilePictures = pgTable("nft_profile_pictures", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  imageUrl: text("image_url").notNull(),
  rarity: text("rarity").notNull().default("common"), // common, rare, epic, legendary
  price: integer("price").notNull(), // price in cents
  totalSupply: integer("total_supply").notNull().default(0), // 0 = unlimited
  mintedCount: integer("minted_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export const userNftOwnership = pgTable("user_nft_ownership", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  nftId: varchar("nft_id").notNull().references(() => nftProfilePictures.id),
  purchasedAt: timestamp("purchased_at").defaultNow(),
});

export const trustBadges = pgTable("trust_badges", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().unique().references(() => users.id),
  type: text("type").notNull().default("standard"), // standard, promoter
  purchasedAt: timestamp("purchased_at").defaultNow(),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
});

export const userRatings = pgTable("user_ratings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  targetUserId: varchar("target_user_id").notNull().references(() => users.id),
  raterUserId: varchar("rater_user_id").notNull().references(() => users.id),
  deliveryRating: integer("delivery_rating").notNull(), // 1-5
  honestyRating: integer("honesty_rating").notNull(), // 1-5
  professionalismRating: integer("professionalism_rating").notNull(), // 1-5
  comment: text("comment"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const promoterStats = pgTable("promoter_stats", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().unique().references(() => users.id),
  lastProjectRating: integer("last_project_rating"), // 1-5
  totalEarnings: decimal("total_earnings", { precision: 18, scale: 2 }).notNull().default("0.00"),
  completedDeals: integer("completed_deals").notNull().default(0),
  successRate: decimal("success_rate", { precision: 5, scale: 2 }).notNull().default("0.00"), // 0-100
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const qpWithdrawals = pgTable("qp_withdrawals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  amount: decimal("amount", { precision: 18, scale: 2 }).notNull(),
  status: text("status").notNull().default("pending"), // pending, completed, cancelled, failed
  withdrawalMethod: text("withdrawal_method").notNull(), // bank, paypal, crypto
  accountDetails: text("account_details"), // encrypted/masked account info
  blockHash: text("block_hash").notNull(),
  previousHash: text("previous_hash"),
  nonce: integer("nonce").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  completedAt: timestamp("completed_at"),
});

export const stories = pgTable("stories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  mediaUrl: text("media_url"),
  textContent: text("text_content"),
  backgroundColor: text("background_color").default("#000000"),
  viewCount: integer("view_count").notNull().default(0),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const storyViews = pgTable("story_views", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  storyId: varchar("story_id").notNull().references(() => stories.id),
  viewerId: varchar("viewer_id").notNull().references(() => users.id),
  viewedAt: timestamp("viewed_at").defaultNow(),
});

export const livestreams = pgTable("livestreams", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  groupId: varchar("group_id").notNull().references(() => groups.id),
  streamerId: varchar("streamer_id").notNull().references(() => users.id),
  isActive: boolean("is_active").default(true).notNull(),
  viewerCount: integer("viewer_count").notNull().default(0),
  startedAt: timestamp("started_at").defaultNow(),
  endedAt: timestamp("ended_at"),
});

export const errorReports = pgTable("error_reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  userAgent: text("user_agent"),
  consoleErrors: text("console_errors").notNull(),
  debugLogs: text("debug_logs"),
  url: text("url"),
  deviceType: text("device_type"),
  browserName: text("browser_name"),
  browserVersion: text("browser_version"),
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Blocked users - prevents messages and calls
export const blockedUsers = pgTable("blocked_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  blockerId: varchar("blocker_id").notNull().references(() => users.id),
  blockedId: varchar("blocked_id").notNull().references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
});

// Muted conversations - no notifications
export const mutedConversations = pgTable("muted_conversations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  conversationId: varchar("conversation_id").notNull().references(() => conversations.id),
  mutedUntil: timestamp("muted_until"), // null = forever, timestamp = until then
  createdAt: timestamp("created_at").defaultNow(),
});

// Favorite/pinned conversations
export const favoriteConversations = pgTable("favorite_conversations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  conversationId: varchar("conversation_id").notNull().references(() => conversations.id),
  createdAt: timestamp("created_at").defaultNow(),
});

// User reports - for moderation
export const userReports = pgTable("user_reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  reporterId: varchar("reporter_id").notNull().references(() => users.id),
  reportedUserId: varchar("reported_user_id").notNull().references(() => users.id),
  conversationId: varchar("conversation_id").references(() => conversations.id),
  reason: text("reason").notNull(), // spam, harassment, inappropriate, scam, other
  description: text("description"),
  status: text("status").notNull().default("pending"), // pending, reviewed, resolved, dismissed
  createdAt: timestamp("created_at").defaultNow(),
});

// ========== ADVERTISING SYSTEM ==========

// Commercial topics for interest-based advertising
export const adTopics = pgTable("ad_topics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().unique(),
  description: text("description"),
  keywords: text("keywords").array(), // Keywords to detect this topic in conversation
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

// User interests - tracks topic interest counts (privacy-preserving)
export const userInterests = pgTable("user_interests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  topicId: varchar("topic_id").notNull().references(() => adTopics.id),
  interestCount: integer("interest_count").notNull().default(0),
  lastUpdated: timestamp("last_updated").defaultNow(),
});

// User session tracking - counts times online for interest scoring
export const userSessions = pgTable("user_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().unique().references(() => users.id),
  sessionCount: integer("session_count").notNull().default(0),
  lastSessionAt: timestamp("last_session_at").defaultNow(),
});

// Advertisers - companies/individuals who create ad campaigns
export const advertisers = pgTable("advertisers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id), // Optional link to user account
  email: text("email").notNull().unique(),
  companyName: text("company_name").notNull(),
  website: text("website"),
  status: text("status").notNull().default("pending"), // pending, approved, suspended
  createdAt: timestamp("created_at").defaultNow(),
});

// Ad campaigns - targeted advertising campaigns
export const adCampaigns = pgTable("ad_campaigns", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  advertiserId: varchar("advertiser_id").notNull().references(() => advertisers.id),
  topicId: varchar("topic_id").notNull().references(() => adTopics.id),
  title: text("title").notNull(),
  description: text("description"),
  imageUrl: text("image_url"),
  linkUrl: text("link_url").notNull(),
  dailyBudget: decimal("daily_budget", { precision: 18, scale: 2 }).notNull(),
  totalBudget: decimal("total_budget", { precision: 18, scale: 2 }).notNull(),
  spentAmount: decimal("spent_amount", { precision: 18, scale: 2 }).notNull().default("0.00"),
  costPerImpression: decimal("cost_per_impression", { precision: 18, scale: 4 }).notNull().default("0.01"), // $0.01 default
  status: text("status").notNull().default("draft"), // draft, active, paused, completed, cancelled
  startDate: timestamp("start_date"),
  endDate: timestamp("end_date"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Ad impressions and clicks - analytics tracking
export const adImpressions = pgTable("ad_impressions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => adCampaigns.id),
  userId: varchar("user_id").notNull().references(() => users.id),
  conversationId: varchar("conversation_id").references(() => conversations.id),
  type: text("type").notNull().default("impression"), // impression, click
  createdAt: timestamp("created_at").defaultNow(),
});

// Ad payments - payments for advertising campaigns
export const adPayments = pgTable("ad_payments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => adCampaigns.id),
  advertiserId: varchar("advertiser_id").notNull().references(() => advertisers.id),
  amount: decimal("amount", { precision: 18, scale: 2 }).notNull(),
  method: text("method").notNull(), // stripe, qp
  status: text("status").notNull().default("pending"), // pending, completed, failed, refunded
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  qpTransactionId: varchar("qp_transaction_id").references(() => qpTransactions.id),
  createdAt: timestamp("created_at").defaultNow(),
});

// User ad preferences - for ad-free option
export const userAdPreferences = pgTable("user_ad_preferences", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().unique().references(() => users.id),
  isAdFree: boolean("is_ad_free").default(false).notNull(),
  adFreeUntil: timestamp("ad_free_until"), // null = permanent if purchased
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
  lastSeen: true,
  isOnline: true,
  passwordHash: true,
  publicKey: true,
});

export const insertGroupSchema = createInsertSchema(groups).omit({
  id: true,
  createdAt: true,
});

export const insertGroupMemberSchema = createInsertSchema(groupMembers).omit({
  id: true,
  joinedAt: true,
});

export const insertGroupKeySchema = createInsertSchema(groupKeys).omit({
  id: true,
  createdAt: true,
});

export const insertConversationSchema = createInsertSchema(conversations).omit({
  id: true,
  createdAt: true,
});

export const insertMessageSchema = createInsertSchema(messages).omit({
  id: true,
  createdAt: true,
  isRead: true,
  editedAt: true,
});

export const insertMessageReactionSchema = createInsertSchema(messageReactions).omit({
  id: true,
  createdAt: true,
});

export const insertPaymentSchema = createInsertSchema(payments).omit({
  id: true,
  createdAt: true,
  status: true,
  stripePaymentIntentId: true,
});

export const insertFriendRequestSchema = createInsertSchema(friendRequests).omit({
  id: true,
  createdAt: true,
  status: true,
});

export const insertWalletSchema = createInsertSchema(wallets).omit({
  id: true,
  createdAt: true,
  balance: true,
});

export const insertQpTransactionSchema = createInsertSchema(qpTransactions).omit({
  id: true,
  createdAt: true,
  blockHash: true,
  previousHash: true,
  nonce: true,
});

export const insertNftProfilePictureSchema = createInsertSchema(nftProfilePictures).omit({
  id: true,
  createdAt: true,
  mintedCount: true,
});

export const insertUserNftOwnershipSchema = createInsertSchema(userNftOwnership).omit({
  id: true,
  purchasedAt: true,
});

export const insertTrustBadgeSchema = createInsertSchema(trustBadges).omit({
  id: true,
  purchasedAt: true,
  stripePaymentIntentId: true,
});

export const insertUserRatingSchema = createInsertSchema(userRatings).omit({
  id: true,
  createdAt: true,
});

export const insertPromoterStatsSchema = createInsertSchema(promoterStats).omit({
  id: true,
  updatedAt: true,
});

export const insertQpWithdrawalSchema = createInsertSchema(qpWithdrawals).omit({
  id: true,
  createdAt: true,
  completedAt: true,
  status: true,
  blockHash: true,
  previousHash: true,
  nonce: true,
});

export const insertStorySchema = createInsertSchema(stories).omit({
  id: true,
  createdAt: true,
  viewCount: true,
});

export const insertStoryViewSchema = createInsertSchema(storyViews).omit({
  id: true,
  viewedAt: true,
});

export const insertLivestreamSchema = createInsertSchema(livestreams).omit({
  id: true,
  startedAt: true,
  endedAt: true,
  viewerCount: true,
  isActive: true,
});

export const insertErrorReportSchema = createInsertSchema(errorReports).omit({
  id: true,
  createdAt: true,
});

export const insertBlockedUserSchema = createInsertSchema(blockedUsers).omit({
  id: true,
  createdAt: true,
});

export const insertMutedConversationSchema = createInsertSchema(mutedConversations).omit({
  id: true,
  createdAt: true,
});

export const insertFavoriteConversationSchema = createInsertSchema(favoriteConversations).omit({
  id: true,
  createdAt: true,
});

export const insertUserReportSchema = createInsertSchema(userReports).omit({
  id: true,
  createdAt: true,
  status: true,
});

// ========== ADVERTISING SYSTEM INSERT SCHEMAS ==========

export const insertAdTopicSchema = createInsertSchema(adTopics).omit({
  id: true,
  createdAt: true,
});

export const insertUserInterestSchema = createInsertSchema(userInterests).omit({
  id: true,
  lastUpdated: true,
});

export const insertUserSessionSchema = createInsertSchema(userSessions).omit({
  id: true,
  lastSessionAt: true,
});

export const insertAdvertiserSchema = createInsertSchema(advertisers).omit({
  id: true,
  createdAt: true,
  status: true,
});

export const insertAdCampaignSchema = createInsertSchema(adCampaigns).omit({
  id: true,
  createdAt: true,
  spentAmount: true,
  status: true,
});

export const insertAdImpressionSchema = createInsertSchema(adImpressions).omit({
  id: true,
  createdAt: true,
});

export const insertAdPaymentSchema = createInsertSchema(adPayments).omit({
  id: true,
  createdAt: true,
  status: true,
});

export const insertUserAdPreferenceSchema = createInsertSchema(userAdPreferences).omit({
  id: true,
  createdAt: true,
});

export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type Conversation = typeof conversations.$inferSelect;
export type InsertConversation = z.infer<typeof insertConversationSchema>;
export type Message = typeof messages.$inferSelect;
export type InsertMessage = z.infer<typeof insertMessageSchema>;
export type Payment = typeof payments.$inferSelect;
export type InsertPayment = z.infer<typeof insertPaymentSchema>;
export type FriendRequest = typeof friendRequests.$inferSelect;
export type InsertFriendRequest = z.infer<typeof insertFriendRequestSchema>;
export type Wallet = typeof wallets.$inferSelect;
export type InsertWallet = z.infer<typeof insertWalletSchema>;
export type QpTransaction = typeof qpTransactions.$inferSelect;
export type InsertQpTransaction = z.infer<typeof insertQpTransactionSchema>;
export type Group = typeof groups.$inferSelect;
export type InsertGroup = z.infer<typeof insertGroupSchema>;
export type GroupMember = typeof groupMembers.$inferSelect;
export type InsertGroupMember = z.infer<typeof insertGroupMemberSchema>;
export type NftProfilePicture = typeof nftProfilePictures.$inferSelect;
export type InsertNftProfilePicture = z.infer<typeof insertNftProfilePictureSchema>;
export type UserNftOwnership = typeof userNftOwnership.$inferSelect;
export type InsertUserNftOwnership = z.infer<typeof insertUserNftOwnershipSchema>;
export type TrustBadge = typeof trustBadges.$inferSelect;
export type InsertTrustBadge = z.infer<typeof insertTrustBadgeSchema>;
export type UserRating = typeof userRatings.$inferSelect;
export type InsertUserRating = z.infer<typeof insertUserRatingSchema>;
export type PromoterStats = typeof promoterStats.$inferSelect;
export type InsertPromoterStats = z.infer<typeof insertPromoterStatsSchema>;
export type QpWithdrawal = typeof qpWithdrawals.$inferSelect;
export type InsertQpWithdrawal = z.infer<typeof insertQpWithdrawalSchema>;
export type Story = typeof stories.$inferSelect;
export type InsertStory = z.infer<typeof insertStorySchema>;
export type StoryView = typeof storyViews.$inferSelect;
export type InsertStoryView = z.infer<typeof insertStoryViewSchema>;
export type Livestream = typeof livestreams.$inferSelect;
export type InsertLivestream = z.infer<typeof insertLivestreamSchema>;
export type ErrorReport = typeof errorReports.$inferSelect;
export type InsertErrorReport = z.infer<typeof insertErrorReportSchema>;
export type BlockedUser = typeof blockedUsers.$inferSelect;
export type InsertBlockedUser = z.infer<typeof insertBlockedUserSchema>;
export type MutedConversation = typeof mutedConversations.$inferSelect;
export type InsertMutedConversation = z.infer<typeof insertMutedConversationSchema>;
export type FavoriteConversation = typeof favoriteConversations.$inferSelect;
export type InsertFavoriteConversation = z.infer<typeof insertFavoriteConversationSchema>;
export type UserReport = typeof userReports.$inferSelect;
export type InsertUserReport = z.infer<typeof insertUserReportSchema>;
export type MessageReaction = typeof messageReactions.$inferSelect;
export type InsertMessageReaction = z.infer<typeof insertMessageReactionSchema>;
export type GroupKey = typeof groupKeys.$inferSelect;
export type InsertGroupKey = z.infer<typeof insertGroupKeySchema>;

// ========== ADVERTISING SYSTEM TYPES ==========
export type AdTopic = typeof adTopics.$inferSelect;
export type InsertAdTopic = z.infer<typeof insertAdTopicSchema>;
export type UserInterest = typeof userInterests.$inferSelect;
export type InsertUserInterest = z.infer<typeof insertUserInterestSchema>;
export type UserSession = typeof userSessions.$inferSelect;
export type InsertUserSession = z.infer<typeof insertUserSessionSchema>;
export type Advertiser = typeof advertisers.$inferSelect;
export type InsertAdvertiser = z.infer<typeof insertAdvertiserSchema>;
export type AdCampaign = typeof adCampaigns.$inferSelect;
export type InsertAdCampaign = z.infer<typeof insertAdCampaignSchema>;
export type AdImpression = typeof adImpressions.$inferSelect;
export type InsertAdImpression = z.infer<typeof insertAdImpressionSchema>;
export type AdPayment = typeof adPayments.$inferSelect;
export type InsertAdPayment = z.infer<typeof insertAdPaymentSchema>;
export type UserAdPreference = typeof userAdPreferences.$inferSelect;
export type InsertUserAdPreference = z.infer<typeof insertUserAdPreferenceSchema>;

// Advertising interfaces
export interface AdCampaignWithStats extends AdCampaign {
  impressionCount: number;
  clickCount: number;
  topic?: AdTopic;
}

export interface UserInterestWithTopic extends UserInterest {
  topic: AdTopic;
  interestScore: number; // interestCount / sessionCount
}

export interface AdToServe {
  campaign: AdCampaign;
  topic: AdTopic;
}

export interface ConversationWithUser extends Conversation {
  otherUser?: UserWithNft;
  group?: Group & { members: UserWithNft[] };
  lastMessage?: Message;
  unreadCount: number;
}

export interface GroupWithMembers extends Group {
  members: User[];
  memberCount: number;
}

export interface MessageReactionGroup {
  emoji: string;
  count: number;
  userIds: string[];
}

export interface MessageWithSender extends Message {
  sender: UserWithNft;
  replyTo?: MessageWithSender | null;
  reactions?: MessageReactionGroup[];
}

export interface QpTransactionWithUsers extends QpTransaction {
  fromUser?: User;
  toUser?: User;
}

export interface NftProfilePictureWithOwnership extends NftProfilePicture {
  isOwned?: boolean;
  isSoldOut?: boolean;
}

export interface TrustBadgeWithRatings extends TrustBadge {
  averageDeliveryRating?: number;
  averageHonestyRating?: number;
  averageProfessionalismRating?: number;
  totalRatings?: number;
  ratings?: UserRating[];
}

export interface UserWithTrustBadge extends User {
  trustBadge?: TrustBadgeWithRatings;
  promoterStats?: PromoterStats;
}

export interface UserWithNft extends User {
  nftImageUrl?: string | null;
}

export interface StoryWithUser extends Story {
  user: UserWithNft;
  hasViewed?: boolean;
  viewers?: UserWithNft[];
}
