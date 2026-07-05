import { db } from "./db";
import { users, conversations, messages, messageReactions, payments, friendRequests, wallets, qpTransactions, groups, groupMembers, groupKeys, nftProfilePictures, userNftOwnership, trustBadges, userRatings, promoterStats, qpWithdrawals, stories, storyViews, livestreams, errorReports, blockedUsers, mutedConversations, favoriteConversations, userReports, adTopics, userInterests, userSessions, advertisers, adCampaigns, adImpressions, adPayments, userAdPreferences } from "@shared/schema";
import type { User, InsertUser, Conversation, InsertConversation, Message, InsertMessage, Payment, InsertPayment, ConversationWithUser, MessageWithSender, MessageReactionGroup, FriendRequest, InsertFriendRequest, Wallet, InsertWallet, QpTransaction, InsertQpTransaction, QpTransactionWithUsers, Group, InsertGroup, GroupMember, InsertGroupMember, GroupWithMembers, NftProfilePicture, InsertNftProfilePicture, UserNftOwnership, InsertUserNftOwnership, NftProfilePictureWithOwnership, TrustBadge, InsertTrustBadge, UserRating, InsertUserRating, PromoterStats, InsertPromoterStats, TrustBadgeWithRatings, QpWithdrawal, InsertQpWithdrawal, UserWithNft, Story, InsertStory, StoryView, InsertStoryView, StoryWithUser, Livestream, InsertLivestream, ErrorReport, InsertErrorReport, GroupKey, AdTopic, InsertAdTopic, UserInterest, InsertUserInterest, Advertiser, InsertAdvertiser, AdCampaign, InsertAdCampaign, AdImpression, InsertAdImpression, AdPayment, InsertAdPayment, UserAdPreference, AdCampaignWithStats, UserReport } from "@shared/schema";
import { eq, ne, and, or, desc, inArray, avg, count, sql as drizzleSql, lt, ilike } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import crypto from "crypto";

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserByDisplayName(displayName: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  createAuthUser(email: string | null, displayName: string, passwordHash: string, avatarColor: string): Promise<User>;
  getAllUsers(): Promise<User[]>;
  searchUsers(query: string): Promise<User[]>;
  updateUserOnlineStatus(userId: string, isOnline: boolean): Promise<void>;
  updateUserPublicKey(userId: string, publicKey: string): Promise<void>;
  updateUserQpAddress(userId: string, qpAddress: string): Promise<void>;
  getUserQpAddress(userId: string): Promise<string | null>;
  getUserByLocalId(localId: string): Promise<User | undefined>;
  deleteUser(userId: string): Promise<void>;
  
  getConversation(id: string): Promise<Conversation | undefined>;
  getConversationByUsers(user1Id: string, user2Id: string): Promise<Conversation | undefined>;
  createConversation(conversation: InsertConversation): Promise<Conversation>;
  getUserConversations(userId: string): Promise<ConversationWithUser[]>;
  
  getMessage(id: string): Promise<Message | undefined>;
  getConversationMessages(conversationId: string): Promise<MessageWithSender[]>;
  createMessage(message: InsertMessage): Promise<Message>;
  markMessagesAsRead(conversationId: string, userId: string): Promise<void>;
  editMessage(messageId: string, content: string): Promise<Message | undefined>;
  addReaction(messageId: string, userId: string, emoji: string): Promise<void>;
  removeReaction(messageId: string, userId: string, emoji: string): Promise<void>;
  getMessageReactions(messageId: string): Promise<import("@shared/schema").MessageReactionGroup[]>;
  pinMessage(conversationId: string, messageId: string | null): Promise<void>;
  searchMessages(conversationId: string, query: string): Promise<MessageWithSender[]>;
  
  createPayment(payment: InsertPayment): Promise<Payment>;
  getUserPayments(userId: string): Promise<Payment[]>;

  createFriendRequest(request: InsertFriendRequest): Promise<FriendRequest>;
  getFriendRequestsByUser(userId: string): Promise<FriendRequest[]>;
  getAllFriendRequests(): Promise<FriendRequest[]>;
  getFriendRequest(senderId: string, receiverId: string): Promise<FriendRequest | undefined>;
  updateFriendRequestStatus(id: string, status: string): Promise<FriendRequest>;
  getFriendsList(userId: string): Promise<User[]>;
  areFriends(userId1: string, userId2: string): Promise<boolean>;

  getOrCreateWallet(userId: string): Promise<Wallet>;
  getWalletBalance(userId: string): Promise<string>;
  loadMoney(userId: string, amount: string): Promise<QpTransaction>;
  sendMoney(fromUserId: string, toUserId: string, amount: string): Promise<QpTransaction>;
  getTransactionHistory(userId: string, limit?: number): Promise<QpTransactionWithUsers[]>;
  getAllTransactions(): Promise<QpTransactionWithUsers[]>;
  createWithdrawal(userId: string, amount: string, withdrawalMethod: string, accountDetails?: string): Promise<QpWithdrawal>;
  getWithdrawalHistory(userId: string, limit?: number): Promise<QpWithdrawal[]>;
  updateWithdrawalStatus(id: string, status: string): Promise<QpWithdrawal>;

  createGroup(group: InsertGroup): Promise<Group>;
  getGroup(id: string): Promise<GroupWithMembers | undefined>;
  getUserGroups(userId: string): Promise<GroupWithMembers[]>;
  addGroupMember(member: InsertGroupMember): Promise<GroupMember>;
  removeGroupMember(groupId: string, userId: string): Promise<void>;
  getGroupMembers(groupId: string): Promise<User[]>;
  isGroupMember(groupId: string, userId: string): Promise<boolean>;
  isGroupAdmin(groupId: string, userId: string): Promise<boolean>;
  banGroupMember(groupId: string, userId: string): Promise<void>;
  muteGroupMember(groupId: string, userId: string, isMuted: boolean): Promise<void>;
  setGroupAdmin(groupId: string, userId: string, isAdmin: boolean): Promise<void>;
  getGroupKey(groupId: string, userId: string): Promise<GroupKey | undefined>;
  setGroupKey(groupId: string, userId: string, encryptedKey: string): Promise<GroupKey>;
  getGroupKeys(groupId: string): Promise<GroupKey[]>;

  getAllNftProfilePictures(userId?: string): Promise<NftProfilePictureWithOwnership[]>;
  getNftProfilePicture(id: string): Promise<NftProfilePicture | undefined>;
  createNftProfilePicture(nft: InsertNftProfilePicture): Promise<NftProfilePicture>;
  purchaseNft(userId: string, nftId: string): Promise<UserNftOwnership>;
  getUserOwnedNfts(userId: string): Promise<NftProfilePicture[]>;
  equipNft(userId: string, nftId: string | null): Promise<void>;
  doesUserOwnNft(userId: string, nftId: string): Promise<boolean>;
  incrementNftMintedCount(nftId: string): Promise<void>;
  listNftForResale(userId: string, nftId: string, newPrice: number): Promise<void>;

  getUserTrustBadge(userId: string): Promise<TrustBadgeWithRatings | undefined>;
  purchaseTrustBadge(userId: string, type: string, stripePaymentIntentId?: string): Promise<TrustBadge>;
  createUserRating(rating: InsertUserRating): Promise<UserRating>;
  getUserRatings(targetUserId: string): Promise<UserRating[]>;
  hasUserRated(targetUserId: string, raterUserId: string): Promise<boolean>;
  getPromoterStats(userId: string): Promise<PromoterStats | undefined>;
  updatePromoterStats(userId: string, stats: Partial<InsertPromoterStats>): Promise<PromoterStats>;
  getUserWithNft(id: string): Promise<UserWithNft | undefined>;

  createStory(story: InsertStory): Promise<Story>;
  getUserActiveStories(userId: string): Promise<StoryWithUser[]>;
  getAllActiveStories(viewerId: string): Promise<StoryWithUser[]>;
  getStory(id: string): Promise<StoryWithUser | undefined>;
  markStoryAsViewed(storyId: string, viewerId: string): Promise<void>;
  deleteExpiredStories(): Promise<number>;
  getUserStoryCountToday(userId: string): Promise<number>;
  updateUserVipStatus(userId: string, isVip: boolean): Promise<void>;
  
  createLivestream(livestream: InsertLivestream): Promise<Livestream>;
  getActiveLivestream(groupId: string): Promise<Livestream | undefined>;
  endLivestream(id: string): Promise<void>;
  updateLivestreamViewerCount(id: string, viewerCount: number): Promise<void>;
  
  deleteExpiredMessages(): Promise<number>;
  deleteOldMessages(): Promise<number>;

  createErrorReport(report: InsertErrorReport): Promise<ErrorReport>;
  getAllErrorReports(): Promise<ErrorReport[]>;
  getErrorReport(id: string): Promise<ErrorReport | undefined>;
  updateErrorReportStatus(id: string, status: string): Promise<ErrorReport | undefined>;

  // Chat management features
  blockUser(blockerId: string, blockedId: string): Promise<void>;
  unblockUser(blockerId: string, blockedId: string): Promise<void>;
  getBlockedUsers(userId: string): Promise<User[]>;
  isUserBlocked(blockerId: string, blockedId: string): Promise<boolean>;
  
  muteConversation(userId: string, conversationId: string, mutedUntil: Date | null): Promise<void>;
  unmuteConversation(userId: string, conversationId: string): Promise<void>;
  
  addFavoriteConversation(userId: string, conversationId: string): Promise<void>;
  removeFavoriteConversation(userId: string, conversationId: string): Promise<void>;
  
  clearConversationMessages(conversationId: string): Promise<void>;
  deleteConversation(conversationId: string): Promise<void>;
  
  createUserReport(reporterId: string, reportedUserId: string, reason: string, description?: string, conversationId?: string): Promise<void>;
  getAllUserReports(): Promise<Array<import("@shared/schema").UserReport & { reporterName: string; reportedUserName: string }>>;
  updateUserReportStatus(reportId: string, status: string): Promise<void>;
  banUser(userId: string): Promise<void>;
  
  getConversationSettings(userId: string, conversationId: string): Promise<{ isMuted: boolean; isFavorite: boolean; mutedUntil: Date | null }>;
}

export class DatabaseStorage implements IStorage {
  async getUserWithNft(id: string): Promise<UserWithNft | undefined> {
    const result = await db
      .select({
        user: users,
        nft: nftProfilePictures,
      })
      .from(users)
      .leftJoin(nftProfilePictures, eq(users.equippedNftId, nftProfilePictures.id))
      .where(eq(users.id, id))
      .limit(1);

    if (!result[0]) return undefined;

    return {
      ...result[0].user,
      nftImageUrl: result[0].nft?.imageUrl || null,
    };
  }

  async getUser(id: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return result[0];
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const result = await db.insert(users).values(insertUser).returning();
    return result[0];
  }

  async updateUserOnlineStatus(userId: string, isOnline: boolean): Promise<void> {
    await db
      .update(users)
      .set({ isOnline, lastSeen: new Date() })
      .where(eq(users.id, userId));
  }

  async updateUserPublicKey(userId: string, publicKey: string): Promise<void> {
    await db
      .update(users)
      .set({ publicKey })
      .where(eq(users.id, userId));
  }

  async updateUserQpAddress(userId: string, qpAddress: string): Promise<void> {
    await db
      .update(users)
      .set({ qpAddress })
      .where(eq(users.id, userId));
  }

  async getUserQpAddress(userId: string): Promise<string | null> {
    const result = await db.select({ qpAddress: users.qpAddress }).from(users).where(eq(users.id, userId)).limit(1);
    return result[0]?.qpAddress ?? null;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.email, email)).limit(1);
    return result[0];
  }

  async getUserByDisplayName(displayName: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(drizzleSql`LOWER(${users.displayName}) = LOWER(${displayName})`).limit(1);
    return result[0];
  }

  async createAuthUser(email: string | null, displayName: string, passwordHash: string, avatarColor: string): Promise<User> {
    const result = await db.insert(users).values({
      email,
      displayName,
      passwordHash,
      avatarColor,
      isAnonymous: false,
    }).returning();
    return result[0];
  }

  async getAllUsers(): Promise<User[]> {
    return await db.select().from(users);
  }

  async searchUsers(query: string): Promise<User[]> {
    const lowerQuery = `%${query.toLowerCase()}%`;
    return await db.select().from(users).where(
      or(
        drizzleSql`LOWER(${users.displayName}) LIKE ${lowerQuery}`,
        drizzleSql`LOWER(${users.email}) LIKE ${lowerQuery}`
      )
    ).limit(20);
  }

  async getUserByLocalId(localId: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.id, localId)).limit(1);
    return result[0];
  }

  async deleteUser(userId: string): Promise<void> {
    await db.transaction(async (tx) => {
      // Step 1: Null out any advertiser account links (optional FK — preserve billing history)
      await tx.update(advertisers).set({ userId: null }).where(eq(advertisers.userId, userId));

      // Step 2: Delete ALL message reactions by this user across every conversation type.
      // This must happen before messages are deleted to avoid orphaned FK references.
      await tx.delete(messageReactions).where(eq(messageReactions.userId, userId));

      // Step 3: Handle groups created by this user.
      // groups.creatorId is NOT NULL, so we must reassign or delete before removing the user row.
      const createdGroupRows = await tx
        .select({ id: groups.id })
        .from(groups)
        .where(eq(groups.creatorId, userId));
      for (const group of createdGroupRows) {
        // Find another non-banned member (excluding the departing user) to promote to creator
        const otherMember = await tx
          .select({ userId: groupMembers.userId })
          .from(groupMembers)
          .where(
            and(
              eq(groupMembers.groupId, group.id),
              ne(groupMembers.userId, userId),
              eq(groupMembers.isBanned, false)
            )
          )
          .limit(1);
        const nextCreatorId = otherMember[0]?.userId;
        if (nextCreatorId) {
          // Hand ownership off to that member
          await tx.update(groups).set({ creatorId: nextCreatorId }).where(eq(groups.id, group.id));
        } else {
          // No remaining members — tear down the whole group
          const groupConvoRows = await tx
            .select({ id: conversations.id })
            .from(conversations)
            .where(eq(conversations.groupId, group.id));
          if (groupConvoRows.length > 0) {
            const gcIds = groupConvoRows.map((c) => c.id);
            await tx.delete(adImpressions).where(inArray(adImpressions.conversationId, gcIds));
            await tx.delete(mutedConversations).where(inArray(mutedConversations.conversationId, gcIds));
            await tx.delete(favoriteConversations).where(inArray(favoriteConversations.conversationId, gcIds));
            await tx.delete(userReports).where(inArray(userReports.conversationId, gcIds));
            const gcMsgRows = await tx
              .select({ id: messages.id })
              .from(messages)
              .where(inArray(messages.conversationId, gcIds));
            if (gcMsgRows.length > 0) {
              const gcMsgIds = gcMsgRows.map((m) => m.id);
              await tx.delete(messageReactions).where(inArray(messageReactions.messageId, gcMsgIds));
              await tx.delete(messages).where(inArray(messages.id, gcMsgIds));
            }
            await tx.delete(conversations).where(inArray(conversations.id, gcIds));
          }
          await tx.delete(groupKeys).where(eq(groupKeys.groupId, group.id));
          await tx.delete(groupMembers).where(eq(groupMembers.groupId, group.id));
          await tx.delete(livestreams).where(eq(livestreams.groupId, group.id));
          await tx.delete(groups).where(eq(groups.id, group.id));
        }
      }

      // Step 4: Delete leaf-level user records (no remaining children that reference them)
      await tx.delete(adImpressions).where(eq(adImpressions.userId, userId));
      await tx.delete(userAdPreferences).where(eq(userAdPreferences.userId, userId));
      await tx.delete(userSessions).where(eq(userSessions.userId, userId));
      await tx.delete(userInterests).where(eq(userInterests.userId, userId));
      await tx.delete(errorReports).where(eq(errorReports.userId, userId));
      await tx.delete(blockedUsers).where(
        or(eq(blockedUsers.blockerId, userId), eq(blockedUsers.blockedId, userId))
      );
      await tx.delete(userReports).where(
        or(eq(userReports.reporterId, userId), eq(userReports.reportedUserId, userId))
      );
      await tx.delete(qpWithdrawals).where(eq(qpWithdrawals.userId, userId));
      await tx.delete(qpTransactions).where(
        or(eq(qpTransactions.fromUserId, userId), eq(qpTransactions.toUserId, userId))
      );
      await tx.delete(wallets).where(eq(wallets.userId, userId));
      await tx.delete(trustBadges).where(eq(trustBadges.userId, userId));
      await tx.delete(userRatings).where(
        or(eq(userRatings.targetUserId, userId), eq(userRatings.raterUserId, userId))
      );
      await tx.delete(promoterStats).where(eq(promoterStats.userId, userId));
      await tx.delete(userNftOwnership).where(eq(userNftOwnership.userId, userId));
      await tx.delete(groupKeys).where(eq(groupKeys.userId, userId));
      await tx.delete(groupMembers).where(eq(groupMembers.userId, userId));
      await tx.delete(livestreams).where(eq(livestreams.streamerId, userId));
      await tx.delete(payments).where(
        or(eq(payments.fromUserId, userId), eq(payments.toUserId, userId))
      );
      await tx.delete(friendRequests).where(
        or(eq(friendRequests.senderId, userId), eq(friendRequests.receiverId, userId))
      );

      // Step 5: Stories — delete story views first, then the stories themselves
      const userStoryRows = await tx
        .select({ id: stories.id })
        .from(stories)
        .where(eq(stories.userId, userId));
      if (userStoryRows.length > 0) {
        const storyIds = userStoryRows.map((s) => s.id);
        await tx.delete(storyViews).where(inArray(storyViews.storyId, storyIds));
      }
      await tx.delete(storyViews).where(eq(storyViews.viewerId, userId));
      await tx.delete(stories).where(eq(stories.userId, userId));

      // Step 6: Direct 1-to-1 conversations and all their content
      const directConvoRows = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          or(eq(conversations.user1Id, userId), eq(conversations.user2Id, userId))
        );
      if (directConvoRows.length > 0) {
        const convoIds = directConvoRows.map((c) => c.id);
        await tx.delete(adImpressions).where(inArray(adImpressions.conversationId, convoIds));
        await tx.delete(mutedConversations).where(inArray(mutedConversations.conversationId, convoIds));
        await tx.delete(favoriteConversations).where(inArray(favoriteConversations.conversationId, convoIds));
        await tx.delete(userReports).where(inArray(userReports.conversationId, convoIds));
        const msgRows = await tx
          .select({ id: messages.id })
          .from(messages)
          .where(inArray(messages.conversationId, convoIds));
        if (msgRows.length > 0) {
          const msgIds = msgRows.map((m) => m.id);
          await tx.delete(messageReactions).where(inArray(messageReactions.messageId, msgIds));
          await tx.delete(messages).where(inArray(messages.id, msgIds));
        }
        await tx.delete(conversations).where(inArray(conversations.id, convoIds));
      }

      // Step 7: User's remaining messages in surviving group conversations
      const remainingMsgRows = await tx
        .select({ id: messages.id })
        .from(messages)
        .where(eq(messages.senderId, userId));
      if (remainingMsgRows.length > 0) {
        const msgIds = remainingMsgRows.map((m) => m.id);
        await tx.delete(messageReactions).where(inArray(messageReactions.messageId, msgIds));
        await tx.delete(messages).where(inArray(messages.id, msgIds));
      }

      // Step 8: Clean up remaining per-user conversation preferences
      await tx.delete(mutedConversations).where(eq(mutedConversations.userId, userId));
      await tx.delete(favoriteConversations).where(eq(favoriteConversations.userId, userId));

      // Step 9: Remove the user row itself
      await tx.delete(users).where(eq(users.id, userId));
    });
  }

  async getConversation(id: string): Promise<Conversation | undefined> {
    const result = await db.select().from(conversations).where(eq(conversations.id, id)).limit(1);
    return result[0];
  }

  async getConversationByUsers(user1Id: string, user2Id: string): Promise<Conversation | undefined> {
    const result = await db
      .select()
      .from(conversations)
      .where(
        or(
          and(eq(conversations.user1Id, user1Id), eq(conversations.user2Id, user2Id)),
          and(eq(conversations.user1Id, user2Id), eq(conversations.user2Id, user1Id))
        )
      )
      .limit(1);
    return result[0];
  }

  async createConversation(insertConversation: InsertConversation): Promise<Conversation> {
    const result = await db.insert(conversations).values(insertConversation).returning();
    return result[0];
  }

  async getUserConversations(userId: string): Promise<ConversationWithUser[]> {
    const userConvos = await db
      .select()
      .from(conversations)
      .where(or(eq(conversations.user1Id, userId), eq(conversations.user2Id, userId)));

    const groupConvos = await db
      .select()
      .from(conversations)
      .innerJoin(groupMembers, eq(conversations.groupId, groupMembers.groupId))
      .where(and(
        eq(groupMembers.userId, userId),
        eq(conversations.isGroup, true)
      ));

    const allConvos = [...userConvos, ...groupConvos.map(gc => gc.conversations)];

    const conversationsWithData = await Promise.all(
      allConvos.map(async (convo) => {
        const lastMessageResult = await db
          .select()
          .from(messages)
          .where(eq(messages.conversationId, convo.id))
          .orderBy(desc(messages.createdAt))
          .limit(1);

        if (convo.isGroup && convo.groupId) {
          const group = await this.getGroup(convo.groupId);
          const unreadMessages = await db
            .select()
            .from(messages)
            .where(
              and(
                eq(messages.conversationId, convo.id),
                eq(messages.isRead, false)
              )
            );

          return {
            ...convo,
            group,
            lastMessage: lastMessageResult[0],
            unreadCount: unreadMessages.length,
          };
        } else {
          const otherUserId = convo.user1Id === userId ? convo.user2Id : convo.user1Id;
          const otherUser = otherUserId ? await this.getUserWithNft(otherUserId) : undefined;

          const unreadMessages = await db
            .select()
            .from(messages)
            .where(
              and(
                eq(messages.conversationId, convo.id),
                eq(messages.isRead, false),
                eq(messages.senderId, otherUserId || '')
              )
            );

          return {
            ...convo,
            otherUser,
            lastMessage: lastMessageResult[0],
            unreadCount: unreadMessages.length,
          };
        }
      })
    );

    return conversationsWithData.sort((a, b) => {
      const aTime = a.lastMessage?.createdAt || a.createdAt;
      const bTime = b.lastMessage?.createdAt || b.createdAt;
      return new Date(bTime!).getTime() - new Date(aTime!).getTime();
    });
  }

  async getMessage(id: string): Promise<Message | undefined> {
    const result = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
    return result[0];
  }

  async getConversationMessages(conversationId: string): Promise<MessageWithSender[]> {
    const msgs = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(messages.createdAt);

    const messagesWithSenders = await Promise.all(
      msgs.map(async (msg) => {
        const sender = await this.getUserWithNft(msg.senderId);
        const reactions = await this.getMessageReactions(msg.id);
        let replyTo: MessageWithSender | null = null;
        if (msg.replyToMessageId) {
          const replyMsg = await db.select().from(messages).where(eq(messages.id, msg.replyToMessageId)).limit(1);
          if (replyMsg[0]) {
            const replySender = await this.getUserWithNft(replyMsg[0].senderId);
            replyTo = { ...replyMsg[0], sender: replySender!, reactions: [] };
          }
        }
        return {
          ...msg,
          sender: sender!,
          reactions,
          replyTo,
        };
      })
    );

    return messagesWithSenders;
  }

  async editMessage(messageId: string, content: string): Promise<Message | undefined> {
    const result = await db
      .update(messages)
      .set({ content, editedAt: new Date() })
      .where(eq(messages.id, messageId))
      .returning();
    return result[0];
  }

  async addReaction(messageId: string, userId: string, emoji: string): Promise<void> {
    await db
      .insert(messageReactions)
      .values({ messageId, userId, emoji })
      .onConflictDoNothing();
  }

  async removeReaction(messageId: string, userId: string, emoji: string): Promise<void> {
    await db
      .delete(messageReactions)
      .where(and(
        eq(messageReactions.messageId, messageId),
        eq(messageReactions.userId, userId),
        eq(messageReactions.emoji, emoji)
      ));
  }

  async getMessageReactions(messageId: string): Promise<MessageReactionGroup[]> {
    const reactions = await db
      .select()
      .from(messageReactions)
      .where(eq(messageReactions.messageId, messageId));

    const grouped = new Map<string, string[]>();
    for (const r of reactions) {
      if (!grouped.has(r.emoji)) grouped.set(r.emoji, []);
      grouped.get(r.emoji)!.push(r.userId);
    }
    return Array.from(grouped.entries()).map(([emoji, userIds]) => ({ emoji, count: userIds.length, userIds }));
  }

  async pinMessage(conversationId: string, messageId: string | null): Promise<void> {
    await db
      .update(conversations)
      .set({ pinnedMessageId: messageId })
      .where(eq(conversations.id, conversationId));
  }

  async searchMessages(conversationId: string, query: string): Promise<MessageWithSender[]> {
    const msgs = await db
      .select()
      .from(messages)
      .where(and(
        eq(messages.conversationId, conversationId),
        ilike(messages.content, `%${query}%`)
      ))
      .orderBy(desc(messages.createdAt))
      .limit(50);

    return await Promise.all(msgs.map(async (msg) => {
      const sender = await this.getUserWithNft(msg.senderId);
      return { ...msg, sender: sender!, reactions: [], replyTo: null };
    }));
  }

  async createMessage(insertMessage: InsertMessage): Promise<Message> {
    const result = await db.insert(messages).values(insertMessage).returning();
    return result[0];
  }

  async markMessagesAsRead(conversationId: string, userId: string): Promise<void> {
    await db
      .update(messages)
      .set({ isRead: true })
      .where(
        and(
          eq(messages.conversationId, conversationId),
          eq(messages.isRead, false),
          eq(messages.senderId, userId)
        )
      );
  }

  async createPayment(insertPayment: InsertPayment): Promise<Payment> {
    const result = await db.insert(payments).values(insertPayment).returning();
    return result[0];
  }

  async getUserPayments(userId: string): Promise<Payment[]> {
    return await db
      .select()
      .from(payments)
      .where(or(eq(payments.fromUserId, userId), eq(payments.toUserId, userId)))
      .orderBy(desc(payments.createdAt));
  }

  async createFriendRequest(request: InsertFriendRequest): Promise<FriendRequest> {
    const result = await db.insert(friendRequests).values(request).returning();
    return result[0];
  }

  async getFriendRequestsByUser(userId: string): Promise<FriendRequest[]> {
    return await db
      .select()
      .from(friendRequests)
      .where(or(eq(friendRequests.senderId, userId), eq(friendRequests.receiverId, userId)))
      .orderBy(desc(friendRequests.createdAt));
  }

  async getAllFriendRequests(): Promise<FriendRequest[]> {
    return await db.select().from(friendRequests).orderBy(desc(friendRequests.createdAt));
  }

  async getFriendRequest(senderId: string, receiverId: string): Promise<FriendRequest | undefined> {
    const result = await db
      .select()
      .from(friendRequests)
      .where(
        or(
          and(eq(friendRequests.senderId, senderId), eq(friendRequests.receiverId, receiverId)),
          and(eq(friendRequests.senderId, receiverId), eq(friendRequests.receiverId, senderId))
        )
      )
      .limit(1);
    return result[0];
  }

  async updateFriendRequestStatus(id: string, status: string): Promise<FriendRequest> {
    const result = await db
      .update(friendRequests)
      .set({ status })
      .where(eq(friendRequests.id, id))
      .returning();
    return result[0];
  }

  async getFriendsList(userId: string): Promise<User[]> {
    const acceptedRequests = await db
      .select()
      .from(friendRequests)
      .where(
        and(
          or(eq(friendRequests.senderId, userId), eq(friendRequests.receiverId, userId)),
          eq(friendRequests.status, "accepted")
        )
      );

    const friendIds = acceptedRequests.map(req => 
      req.senderId === userId ? req.receiverId : req.senderId
    );

    if (friendIds.length === 0) return [];

    return await db
      .select()
      .from(users)
      .where(or(...friendIds.map(id => eq(users.id, id))));
  }

  async areFriends(userId1: string, userId2: string): Promise<boolean> {
    const result = await db
      .select()
      .from(friendRequests)
      .where(
        and(
          or(
            and(eq(friendRequests.senderId, userId1), eq(friendRequests.receiverId, userId2)),
            and(eq(friendRequests.senderId, userId2), eq(friendRequests.receiverId, userId1))
          ),
          eq(friendRequests.status, "accepted")
        )
      )
      .limit(1);

    return result.length > 0;
  }
  async getOrCreateWallet(userId: string): Promise<Wallet> {
    let wallet = await db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1);
    
    if (!wallet || wallet.length === 0) {
      const newWallet = await db.insert(wallets).values({ userId }).returning();
      return newWallet[0];
    }
    
    return wallet[0];
  }

  async getWalletBalance(userId: string): Promise<string> {
    const wallet = await this.getOrCreateWallet(userId);
    return wallet.balance;
  }

  private generateBlockHash(data: string, previousHash: string, nonce: number): string {
    const hash = crypto.createHash('sha256');
    hash.update(data + previousHash + nonce);
    return hash.digest('hex');
  }

  private async getLastTransaction(): Promise<QpTransaction | undefined> {
    const result = await db.select().from(qpTransactions).orderBy(desc(qpTransactions.createdAt)).limit(1);
    return result[0];
  }

  async loadMoney(userId: string, amount: string): Promise<QpTransaction> {
    const wallet = await this.getOrCreateWallet(userId);
    const lastTx = await this.getLastTransaction();
    const previousHash = lastTx?.blockHash || '0';
    const nonce = Math.floor(Math.random() * 1000000);
    const blockHash = this.generateBlockHash(`LOAD:${userId}:${amount}`, previousHash, nonce);

    await db.update(wallets)
      .set({ balance: (parseFloat(wallet.balance) + parseFloat(amount)).toFixed(2) })
      .where(eq(wallets.userId, userId));

    const tx = await db.insert(qpTransactions).values({
      toUserId: userId,
      amount,
      type: 'load',
      blockHash,
      previousHash,
      nonce,
    }).returning();

    return tx[0];
  }

  async sendMoney(fromUserId: string, toUserId: string, amount: string): Promise<QpTransaction> {
    await this.getOrCreateWallet(fromUserId);
    await this.getOrCreateWallet(toUserId);

    const amountNum = parseFloat(amount);
    if (isNaN(amountNum) || amountNum <= 0) throw new Error('Invalid amount');

    const lastTx = await this.getLastTransaction();
    const previousHash = lastTx?.blockHash || '0';
    const nonce = Math.floor(Math.random() * 1000000);
    const blockHash = this.generateBlockHash(`SEND:${fromUserId}:${toUserId}:${amount}`, previousHash, nonce);

    return await db.transaction(async (tx) => {
      const deducted = await tx.update(wallets)
        .set({ balance: drizzleSql`(${wallets.balance}::numeric - ${amountNum}::numeric)::text` })
        .where(and(
          eq(wallets.userId, fromUserId),
          drizzleSql`${wallets.balance}::numeric >= ${amountNum}::numeric`
        ))
        .returning({ balance: wallets.balance });

      if (deducted.length === 0) throw new Error('Insufficient balance');

      await tx.update(wallets)
        .set({ balance: drizzleSql`(${wallets.balance}::numeric + ${amountNum}::numeric)::text` })
        .where(eq(wallets.userId, toUserId));

      const result = await tx.insert(qpTransactions).values({
        fromUserId,
        toUserId,
        amount,
        type: 'send',
        blockHash,
        previousHash,
        nonce,
      }).returning();

      return result[0];
    });
  }

  async getTransactionHistory(userId: string, limit: number = 10): Promise<QpTransactionWithUsers[]> {
    const txs = await db.select()
      .from(qpTransactions)
      .where(
        or(
          eq(qpTransactions.fromUserId, userId),
          eq(qpTransactions.toUserId, userId)
        )
      )
      .orderBy(desc(qpTransactions.createdAt))
      .limit(limit);

    const results: QpTransactionWithUsers[] = [];
    for (const tx of txs) {
      const fromUser = tx.fromUserId ? await this.getUser(tx.fromUserId) : undefined;
      const toUser = tx.toUserId ? await this.getUser(tx.toUserId) : undefined;
      results.push({ ...tx, fromUser, toUser });
    }

    return results;
  }

  async getAllTransactions(): Promise<QpTransactionWithUsers[]> {
    const txs = await db.select()
      .from(qpTransactions)
      .orderBy(desc(qpTransactions.createdAt));

    const results: QpTransactionWithUsers[] = [];
    for (const tx of txs) {
      const fromUser = tx.fromUserId ? await this.getUser(tx.fromUserId) : undefined;
      const toUser = tx.toUserId ? await this.getUser(tx.toUserId) : undefined;
      results.push({ ...tx, fromUser, toUser });
    }

    return results;
  }

  async createWithdrawal(userId: string, amount: string, withdrawalMethod: string, accountDetails?: string): Promise<QpWithdrawal> {
    const wallet = await this.getOrCreateWallet(userId);
    
    if (parseFloat(wallet.balance) < parseFloat(amount)) {
      throw new Error('Insufficient balance for withdrawal');
    }

    const lastTx = await this.getLastTransaction();
    const previousHash = lastTx?.blockHash || '0';
    const nonce = Math.floor(Math.random() * 1000000);
    const blockHash = this.generateBlockHash(`WITHDRAW:${userId}:${amount}:${withdrawalMethod}`, previousHash, nonce);

    await db.update(wallets)
      .set({ balance: (parseFloat(wallet.balance) - parseFloat(amount)).toFixed(2) })
      .where(eq(wallets.userId, userId));

    const withdrawal = await db.insert(qpWithdrawals).values({
      userId,
      amount,
      withdrawalMethod,
      accountDetails,
      blockHash,
      previousHash,
      nonce,
      status: 'pending',
    }).returning();

    return withdrawal[0];
  }

  async getWithdrawalHistory(userId: string, limit: number = 10): Promise<QpWithdrawal[]> {
    const withdrawals = await db.select()
      .from(qpWithdrawals)
      .where(eq(qpWithdrawals.userId, userId))
      .orderBy(desc(qpWithdrawals.createdAt))
      .limit(limit);

    return withdrawals;
  }

  async updateWithdrawalStatus(id: string, status: string): Promise<QpWithdrawal> {
    const result = await db.update(qpWithdrawals)
      .set({ 
        status,
        completedAt: status === 'completed' ? new Date() : undefined
      })
      .where(eq(qpWithdrawals.id, id))
      .returning();

    return result[0];
  }

  async createGroup(insertGroup: InsertGroup): Promise<Group> {
    const result = await db.insert(groups).values(insertGroup).returning();
    return result[0];
  }

  async getGroup(id: string): Promise<GroupWithMembers | undefined> {
    const result = await db.select().from(groups).where(eq(groups.id, id)).limit(1);
    if (!result[0]) return undefined;

    const members = await this.getGroupMembers(id);
    return {
      ...result[0],
      members,
      memberCount: members.length,
    };
  }

  async getUserGroups(userId: string): Promise<GroupWithMembers[]> {
    const memberRecords = await db.select()
      .from(groupMembers)
      .where(eq(groupMembers.userId, userId));

    const groupIds = memberRecords.map(m => m.groupId);
    if (groupIds.length === 0) return [];

    const groupRecords = await db.select()
      .from(groups)
      .where(inArray(groups.id, groupIds));

    const results: GroupWithMembers[] = [];
    for (const group of groupRecords) {
      const members = await this.getGroupMembers(group.id);
      results.push({
        ...group,
        members,
        memberCount: members.length,
      });
    }

    return results;
  }

  async addGroupMember(member: InsertGroupMember): Promise<GroupMember> {
    const result = await db.insert(groupMembers).values(member).returning();
    return result[0];
  }

  async removeGroupMember(groupId: string, userId: string): Promise<void> {
    await db.delete(groupMembers)
      .where(and(
        eq(groupMembers.groupId, groupId),
        eq(groupMembers.userId, userId)
      ));
  }

  async getGroupMembers(groupId: string): Promise<User[]> {
    const memberRecords = await db.select()
      .from(groupMembers)
      .where(eq(groupMembers.groupId, groupId));

    const userIds = memberRecords.map(m => m.userId);
    if (userIds.length === 0) return [];

    const userResults = await db.select()
      .from(users)
      .where(inArray(users.id, userIds));

    return userResults;
  }

  async isGroupMember(groupId: string, userId: string): Promise<boolean> {
    const result = await db.select()
      .from(groupMembers)
      .where(and(
        eq(groupMembers.groupId, groupId),
        eq(groupMembers.userId, userId)
      ))
      .limit(1);

    return result.length > 0;
  }

  async isGroupAdmin(groupId: string, userId: string): Promise<boolean> {
    const result = await db.select()
      .from(groupMembers)
      .where(and(
        eq(groupMembers.groupId, groupId),
        eq(groupMembers.userId, userId),
        eq(groupMembers.isAdmin, true)
      ))
      .limit(1);

    return result.length > 0;
  }

  async banGroupMember(groupId: string, userId: string): Promise<void> {
    await db.update(groupMembers)
      .set({ isBanned: true })
      .where(and(
        eq(groupMembers.groupId, groupId),
        eq(groupMembers.userId, userId)
      ));
  }

  async muteGroupMember(groupId: string, userId: string, isMuted: boolean): Promise<void> {
    await db.update(groupMembers)
      .set({ isMuted })
      .where(and(
        eq(groupMembers.groupId, groupId),
        eq(groupMembers.userId, userId)
      ));
  }

  async setGroupAdmin(groupId: string, userId: string, isAdmin: boolean): Promise<void> {
    await db.update(groupMembers)
      .set({ isAdmin })
      .where(and(
        eq(groupMembers.groupId, groupId),
        eq(groupMembers.userId, userId)
      ));
  }

  async getGroupKey(groupId: string, userId: string): Promise<GroupKey | undefined> {
    const result = await db.select().from(groupKeys)
      .where(and(eq(groupKeys.groupId, groupId), eq(groupKeys.userId, userId)))
      .limit(1);
    return result[0];
  }

  async setGroupKey(groupId: string, userId: string, encryptedKey: string): Promise<GroupKey> {
    const existing = await this.getGroupKey(groupId, userId);
    if (existing) {
      const updated = await db.update(groupKeys)
        .set({ encryptedKey })
        .where(and(eq(groupKeys.groupId, groupId), eq(groupKeys.userId, userId)))
        .returning();
      return updated[0];
    }
    const inserted = await db.insert(groupKeys).values({ groupId, userId, encryptedKey }).returning();
    return inserted[0];
  }

  async getGroupKeys(groupId: string): Promise<GroupKey[]> {
    return await db.select().from(groupKeys).where(eq(groupKeys.groupId, groupId));
  }

  async getAllNftProfilePictures(userId?: string): Promise<NftProfilePictureWithOwnership[]> {
    const nfts = await db.select().from(nftProfilePictures);
    
    if (!userId) {
      return nfts.map(nft => ({
        ...nft,
        isOwned: false,
        isSoldOut: nft.totalSupply > 0 && nft.mintedCount >= nft.totalSupply,
      }));
    }

    const ownerships = await db.select()
      .from(userNftOwnership)
      .where(eq(userNftOwnership.userId, userId));
    
    const ownedNftIds = new Set(ownerships.map(o => o.nftId));

    return nfts.map(nft => ({
      ...nft,
      isOwned: ownedNftIds.has(nft.id),
      isSoldOut: nft.totalSupply > 0 && nft.mintedCount >= nft.totalSupply,
    }));
  }

  async getNftProfilePicture(id: string): Promise<NftProfilePicture | undefined> {
    const result = await db.select().from(nftProfilePictures).where(eq(nftProfilePictures.id, id)).limit(1);
    return result[0];
  }

  async createNftProfilePicture(nft: InsertNftProfilePicture): Promise<NftProfilePicture> {
    const result = await db.insert(nftProfilePictures).values(nft).returning();
    return result[0];
  }

  async purchaseNft(userId: string, nftId: string): Promise<UserNftOwnership> {
    const result = await db.insert(userNftOwnership).values({
      userId,
      nftId,
    }).returning();
    return result[0];
  }

  async getUserOwnedNfts(userId: string): Promise<NftProfilePicture[]> {
    const ownerships = await db.select()
      .from(userNftOwnership)
      .where(eq(userNftOwnership.userId, userId));

    const nftIds = ownerships.map(o => o.nftId);
    if (nftIds.length === 0) return [];

    const nfts = await db.select()
      .from(nftProfilePictures)
      .where(inArray(nftProfilePictures.id, nftIds));

    return nfts;
  }

  async equipNft(userId: string, nftId: string | null): Promise<void> {
    await db.update(users)
      .set({ equippedNftId: nftId })
      .where(eq(users.id, userId));
  }

  async doesUserOwnNft(userId: string, nftId: string): Promise<boolean> {
    const result = await db.select()
      .from(userNftOwnership)
      .where(and(
        eq(userNftOwnership.userId, userId),
        eq(userNftOwnership.nftId, nftId)
      ))
      .limit(1);

    return result.length > 0;
  }

  async incrementNftMintedCount(nftId: string): Promise<void> {
    const nft = await this.getNftProfilePicture(nftId);
    if (!nft) return;

    await db.update(nftProfilePictures)
      .set({ mintedCount: nft.mintedCount + 1 })
      .where(eq(nftProfilePictures.id, nftId));
  }

  async listNftForResale(userId: string, nftId: string, newPrice: number): Promise<void> {
    const ownsNft = await this.doesUserOwnNft(userId, nftId);
    if (!ownsNft) {
      throw new Error("User does not own this NFT");
    }

    await db.delete(userNftOwnership)
      .where(and(
        eq(userNftOwnership.userId, userId),
        eq(userNftOwnership.nftId, nftId)
      ));

    const nft = await this.getNftProfilePicture(nftId);
    if (nft) {
      await db.update(nftProfilePictures)
        .set({ 
          price: newPrice,
          mintedCount: Math.max(0, nft.mintedCount - 1)
        })
        .where(eq(nftProfilePictures.id, nftId));
    }

    await db.update(users)
      .set({ equippedNftId: null })
      .where(and(
        eq(users.id, userId),
        eq(users.equippedNftId, nftId)
      ));
  }

  async getUserTrustBadge(userId: string): Promise<TrustBadgeWithRatings | undefined> {
    const result = await db.select()
      .from(trustBadges)
      .where(eq(trustBadges.userId, userId))
      .limit(1);

    if (!result[0]) return undefined;

    const ratings = await db.select()
      .from(userRatings)
      .where(eq(userRatings.targetUserId, userId));

    const totalRatings = ratings.length;
    const averageDeliveryRating = totalRatings > 0 
      ? ratings.reduce((sum, r) => sum + r.deliveryRating, 0) / totalRatings 
      : 0;
    const averageHonestyRating = totalRatings > 0 
      ? ratings.reduce((sum, r) => sum + r.honestyRating, 0) / totalRatings 
      : 0;
    const averageProfessionalismRating = totalRatings > 0 
      ? ratings.reduce((sum, r) => sum + r.professionalismRating, 0) / totalRatings 
      : 0;

    return {
      ...result[0],
      averageDeliveryRating,
      averageHonestyRating,
      averageProfessionalismRating,
      totalRatings,
      ratings,
    };
  }

  async purchaseTrustBadge(userId: string, type: string, stripePaymentIntentId?: string): Promise<TrustBadge> {
    const result = await db.insert(trustBadges)
      .values({
        userId,
        type,
        stripePaymentIntentId,
      })
      .returning();

    return result[0];
  }

  async createUserRating(rating: InsertUserRating): Promise<UserRating> {
    const result = await db.insert(userRatings).values(rating).returning();
    return result[0];
  }

  async getUserRatings(targetUserId: string): Promise<UserRating[]> {
    return await db.select()
      .from(userRatings)
      .where(eq(userRatings.targetUserId, targetUserId))
      .orderBy(desc(userRatings.createdAt));
  }

  async hasUserRated(targetUserId: string, raterUserId: string): Promise<boolean> {
    const result = await db.select()
      .from(userRatings)
      .where(and(
        eq(userRatings.targetUserId, targetUserId),
        eq(userRatings.raterUserId, raterUserId)
      ))
      .limit(1);

    return result.length > 0;
  }

  async getPromoterStats(userId: string): Promise<PromoterStats | undefined> {
    const result = await db.select()
      .from(promoterStats)
      .where(eq(promoterStats.userId, userId))
      .limit(1);

    return result[0];
  }

  async updatePromoterStats(userId: string, stats: Partial<InsertPromoterStats>): Promise<PromoterStats> {
    const existing = await this.getPromoterStats(userId);

    if (existing) {
      const result = await db.update(promoterStats)
        .set({ ...stats, updatedAt: new Date() })
        .where(eq(promoterStats.userId, userId))
        .returning();
      return result[0];
    } else {
      const result = await db.insert(promoterStats)
        .values({ userId, ...stats })
        .returning();
      return result[0];
    }
  }

  async createStory(story: InsertStory): Promise<Story> {
    const result = await db.insert(stories).values(story).returning();
    return result[0];
  }

  async getUserActiveStories(userId: string): Promise<StoryWithUser[]> {
    const now = new Date();
    const result = await db
      .select({
        story: stories,
        user: users,
        nft: nftProfilePictures,
      })
      .from(stories)
      .innerJoin(users, eq(stories.userId, users.id))
      .leftJoin(nftProfilePictures, eq(users.equippedNftId, nftProfilePictures.id))
      .where(and(
        eq(stories.userId, userId),
        drizzleSql`${stories.expiresAt} > ${now}`
      ))
      .orderBy(desc(stories.createdAt));

    return result.map(r => ({
      ...r.story,
      user: {
        ...r.user,
        nftImageUrl: r.nft?.imageUrl || null,
      },
    }));
  }

  async getAllActiveStories(viewerId: string): Promise<StoryWithUser[]> {
    const now = new Date();
    const result = await db
      .select({
        story: stories,
        user: users,
        nft: nftProfilePictures,
        viewed: drizzleSql<number>`COUNT(CASE WHEN ${storyViews.viewerId} = ${viewerId} THEN 1 END)`.as('viewed_count'),
      })
      .from(stories)
      .innerJoin(users, eq(stories.userId, users.id))
      .leftJoin(nftProfilePictures, eq(users.equippedNftId, nftProfilePictures.id))
      .leftJoin(storyViews, eq(stories.id, storyViews.storyId))
      .where(drizzleSql`${stories.expiresAt} > ${now}`)
      .groupBy(stories.id, users.id, nftProfilePictures.id)
      .orderBy(desc(stories.createdAt));

    return result.map(r => ({
      ...r.story,
      user: {
        ...r.user,
        nftImageUrl: r.nft?.imageUrl || null,
      },
      hasViewed: r.viewed > 0,
    }));
  }

  async getStory(id: string): Promise<StoryWithUser | undefined> {
    const result = await db
      .select({
        story: stories,
        user: users,
        nft: nftProfilePictures,
      })
      .from(stories)
      .innerJoin(users, eq(stories.userId, users.id))
      .leftJoin(nftProfilePictures, eq(users.equippedNftId, nftProfilePictures.id))
      .where(eq(stories.id, id))
      .limit(1);

    if (!result[0]) return undefined;

    const viewers = await db
      .select({
        viewer: users,
        nft: nftProfilePictures,
      })
      .from(storyViews)
      .innerJoin(users, eq(storyViews.viewerId, users.id))
      .leftJoin(nftProfilePictures, eq(users.equippedNftId, nftProfilePictures.id))
      .where(eq(storyViews.storyId, id));

    return {
      ...result[0].story,
      user: {
        ...result[0].user,
        nftImageUrl: result[0].nft?.imageUrl || null,
      },
      viewers: viewers.map(v => ({
        ...v.viewer,
        nftImageUrl: v.nft?.imageUrl || null,
      })),
    };
  }

  async markStoryAsViewed(storyId: string, viewerId: string): Promise<void> {
    const existingView = await db
      .select()
      .from(storyViews)
      .where(and(
        eq(storyViews.storyId, storyId),
        eq(storyViews.viewerId, viewerId)
      ))
      .limit(1);

    if (existingView.length === 0) {
      await db.insert(storyViews).values({ storyId, viewerId });
      await db
        .update(stories)
        .set({ viewCount: drizzleSql`${stories.viewCount} + 1` })
        .where(eq(stories.id, storyId));
    }
  }

  async deleteExpiredStories(): Promise<number> {
    const now = new Date();
    const result = await db
      .delete(stories)
      .where(lt(stories.expiresAt, now))
      .returning();
    return result.length;
  }

  async getUserStoryCountToday(userId: string): Promise<number> {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const result = await db
      .select({ count: drizzleSql<number>`count(*)` })
      .from(stories)
      .where(and(
        eq(stories.userId, userId),
        drizzleSql`${stories.createdAt} >= ${startOfDay}`
      ));

    return Number(result[0]?.count || 0);
  }

  async updateUserVipStatus(userId: string, isVip: boolean): Promise<void> {
    await db
      .update(users)
      .set({ isVip })
      .where(eq(users.id, userId));
  }

  async deleteExpiredMessages(): Promise<number> {
    const now = new Date();
    const result = await db
      .delete(messages)
      .where(and(
        eq(messages.isEphemeral, true),
        lt(messages.expiresAt, now)
      ))
      .returning();
    return result.length;
  }

  async deleteOldMessages(): Promise<number> {
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

    const result = await db
      .delete(messages)
      .where(lt(messages.createdAt, threeDaysAgo))
      .returning();
    return result.length;
  }

  async createLivestream(livestream: InsertLivestream): Promise<Livestream> {
    const result = await db.insert(livestreams).values(livestream).returning();
    return result[0];
  }

  async getActiveLivestream(groupId: string): Promise<Livestream | undefined> {
    const result = await db
      .select()
      .from(livestreams)
      .where(and(
        eq(livestreams.groupId, groupId),
        eq(livestreams.isActive, true)
      ))
      .limit(1);
    return result[0];
  }

  async endLivestream(id: string): Promise<void> {
    await db
      .update(livestreams)
      .set({ isActive: false, endedAt: new Date() })
      .where(eq(livestreams.id, id));
  }

  async updateLivestreamViewerCount(id: string, viewerCount: number): Promise<void> {
    await db
      .update(livestreams)
      .set({ viewerCount })
      .where(eq(livestreams.id, id));
  }

  async createErrorReport(report: InsertErrorReport): Promise<ErrorReport> {
    const result = await db.insert(errorReports).values(report).returning();
    return result[0];
  }

  async getAllErrorReports(): Promise<ErrorReport[]> {
    const result = await db
      .select()
      .from(errorReports)
      .orderBy(desc(errorReports.createdAt));
    return result;
  }

  async getErrorReport(id: string): Promise<ErrorReport | undefined> {
    const result = await db
      .select()
      .from(errorReports)
      .where(eq(errorReports.id, id))
      .limit(1);
    return result[0];
  }

  async updateErrorReportStatus(id: string, status: string): Promise<ErrorReport | undefined> {
    const result = await db
      .update(errorReports)
      .set({ status })
      .where(eq(errorReports.id, id))
      .returning();
    return result[0];
  }

  // ============ CHAT MANAGEMENT FEATURES ============

  async blockUser(blockerId: string, blockedId: string): Promise<void> {
    // Check if already blocked
    const existing = await db
      .select()
      .from(blockedUsers)
      .where(and(
        eq(blockedUsers.blockerId, blockerId),
        eq(blockedUsers.blockedId, blockedId)
      ))
      .limit(1);
    
    if (existing.length === 0) {
      await db.insert(blockedUsers).values({ blockerId, blockedId });
      // Apple Guideline 1.2: blocking a user must also notify the developer
      // of the potentially inappropriate content, not just silence them.
      await this.createUserReport(
        blockerId,
        blockedId,
        "blocked_user",
        "Automatically reported: user was blocked by another user."
      );
    }
  }

  async unblockUser(blockerId: string, blockedId: string): Promise<void> {
    await db
      .delete(blockedUsers)
      .where(and(
        eq(blockedUsers.blockerId, blockerId),
        eq(blockedUsers.blockedId, blockedId)
      ));
  }

  async getBlockedUsers(userId: string): Promise<User[]> {
    const blocked = await db
      .select({ user: users })
      .from(blockedUsers)
      .innerJoin(users, eq(blockedUsers.blockedId, users.id))
      .where(eq(blockedUsers.blockerId, userId));
    
    return blocked.map(b => b.user);
  }

  async isUserBlocked(blockerId: string, blockedId: string): Promise<boolean> {
    const result = await db
      .select()
      .from(blockedUsers)
      .where(and(
        eq(blockedUsers.blockerId, blockerId),
        eq(blockedUsers.blockedId, blockedId)
      ))
      .limit(1);
    
    return result.length > 0;
  }

  async muteConversation(userId: string, conversationId: string, mutedUntil: Date | null): Promise<void> {
    // Remove any existing mute first
    await this.unmuteConversation(userId, conversationId);
    
    // Add new mute
    await db.insert(mutedConversations).values({
      userId,
      conversationId,
      mutedUntil,
    });
  }

  async unmuteConversation(userId: string, conversationId: string): Promise<void> {
    await db
      .delete(mutedConversations)
      .where(and(
        eq(mutedConversations.userId, userId),
        eq(mutedConversations.conversationId, conversationId)
      ));
  }

  async addFavoriteConversation(userId: string, conversationId: string): Promise<void> {
    // Check if already favorite
    const existing = await db
      .select()
      .from(favoriteConversations)
      .where(and(
        eq(favoriteConversations.userId, userId),
        eq(favoriteConversations.conversationId, conversationId)
      ))
      .limit(1);
    
    if (existing.length === 0) {
      await db.insert(favoriteConversations).values({ userId, conversationId });
    }
  }

  async removeFavoriteConversation(userId: string, conversationId: string): Promise<void> {
    await db
      .delete(favoriteConversations)
      .where(and(
        eq(favoriteConversations.userId, userId),
        eq(favoriteConversations.conversationId, conversationId)
      ));
  }

  async clearConversationMessages(conversationId: string): Promise<void> {
    await db
      .delete(messages)
      .where(eq(messages.conversationId, conversationId));
  }

  async deleteConversation(conversationId: string): Promise<void> {
    // First delete all messages
    await this.clearConversationMessages(conversationId);
    
    // Delete mute/favorite entries
    await db.delete(mutedConversations).where(eq(mutedConversations.conversationId, conversationId));
    await db.delete(favoriteConversations).where(eq(favoriteConversations.conversationId, conversationId));
    
    // Delete the conversation itself
    await db
      .delete(conversations)
      .where(eq(conversations.id, conversationId));
  }

  async createUserReport(
    reporterId: string, 
    reportedUserId: string, 
    reason: string, 
    description?: string, 
    conversationId?: string
  ): Promise<void> {
    await db.insert(userReports).values({
      reporterId,
      reportedUserId,
      reason,
      description: description || null,
      conversationId: conversationId || null,
    });
  }

  async getAllUserReports(): Promise<Array<UserReport & { reporterName: string; reportedUserName: string }>> {
    const reporterAlias = alias(users, "reporter");
    const reportedAlias = alias(users, "reported");
    const result = await db
      .select({
        report: userReports,
        reporterName: reporterAlias.displayName,
        reportedUserName: reportedAlias.displayName,
      })
      .from(userReports)
      .leftJoin(reporterAlias, eq(userReports.reporterId, reporterAlias.id))
      .leftJoin(reportedAlias, eq(userReports.reportedUserId, reportedAlias.id))
      .orderBy(desc(userReports.createdAt));

    return result.map((r) => ({
      ...r.report,
      reporterName: r.reporterName || "Unknown",
      reportedUserName: r.reportedUserName || "Unknown",
    }));
  }

  async updateUserReportStatus(reportId: string, status: string): Promise<void> {
    await db.update(userReports).set({ status }).where(eq(userReports.id, reportId));
  }

  async banUser(userId: string): Promise<void> {
    await db.update(users).set({ isBanned: true }).where(eq(users.id, userId));
  }

  async getConversationSettings(
    userId: string, 
    conversationId: string
  ): Promise<{ isMuted: boolean; isFavorite: boolean; mutedUntil: Date | null }> {
    const muteResult = await db
      .select()
      .from(mutedConversations)
      .where(and(
        eq(mutedConversations.userId, userId),
        eq(mutedConversations.conversationId, conversationId)
      ))
      .limit(1);
    
    const favoriteResult = await db
      .select()
      .from(favoriteConversations)
      .where(and(
        eq(favoriteConversations.userId, userId),
        eq(favoriteConversations.conversationId, conversationId)
      ))
      .limit(1);
    
    const isMuted = muteResult.length > 0;
    const mutedUntil = isMuted ? muteResult[0].mutedUntil : null;
    const isFavorite = favoriteResult.length > 0;
    
    return { isMuted, isFavorite, mutedUntil };
  }

  // ============ ADVERTISING SYSTEM ============

  async getActiveAdTopics(): Promise<AdTopic[]> {
    return await db.select().from(adTopics).where(eq(adTopics.isActive, true));
  }

  async getAdTopic(id: string): Promise<AdTopic | undefined> {
    const result = await db.select().from(adTopics).where(eq(adTopics.id, id)).limit(1);
    return result[0];
  }

  async incrementUserInterest(userId: string, topicId: string, increment: number = 1): Promise<void> {
    const existing = await db
      .select()
      .from(userInterests)
      .where(and(eq(userInterests.userId, userId), eq(userInterests.topicId, topicId)))
      .limit(1);

    if (existing.length > 0) {
      await db
        .update(userInterests)
        .set({
          interestCount: drizzleSql`${userInterests.interestCount} + ${increment}`,
          lastUpdated: new Date(),
        })
        .where(eq(userInterests.id, existing[0].id));
    } else {
      await db.insert(userInterests).values({
        userId,
        topicId,
        interestCount: increment,
      });
    }
  }

  async incrementUserSession(userId: string): Promise<void> {
    const existing = await db
      .select()
      .from(userSessions)
      .where(eq(userSessions.userId, userId))
      .limit(1);

    if (existing.length > 0) {
      await db
        .update(userSessions)
        .set({
          sessionCount: drizzleSql`${userSessions.sessionCount} + 1`,
          lastSessionAt: new Date(),
        })
        .where(eq(userSessions.id, existing[0].id));
    } else {
      await db.insert(userSessions).values({
        userId,
        sessionCount: 1,
      });
    }
  }

  async getUserInterests(userId: string): Promise<UserInterest[]> {
    return await db
      .select()
      .from(userInterests)
      .where(eq(userInterests.userId, userId))
      .orderBy(desc(userInterests.interestCount));
  }

  async getUserSessionCount(userId: string): Promise<number> {
    const result = await db
      .select()
      .from(userSessions)
      .where(eq(userSessions.userId, userId))
      .limit(1);
    return result[0]?.sessionCount || 0;
  }

  async getUserAdPreferences(userId: string): Promise<UserAdPreference | undefined> {
    const result = await db
      .select()
      .from(userAdPreferences)
      .where(eq(userAdPreferences.userId, userId))
      .limit(1);
    return result[0];
  }

  async setUserAdFree(userId: string, adFreeUntil: Date | null): Promise<void> {
    const existing = await this.getUserAdPreferences(userId);
    
    if (existing) {
      await db
        .update(userAdPreferences)
        .set({ isAdFree: true, adFreeUntil })
        .where(eq(userAdPreferences.id, existing.id));
    } else {
      await db.insert(userAdPreferences).values({
        userId,
        isAdFree: true,
        adFreeUntil,
      });
    }
  }

  async getActiveCampaignForTopic(topicId: string): Promise<AdCampaign | undefined> {
    const result = await db
      .select()
      .from(adCampaigns)
      .where(and(
        eq(adCampaigns.topicId, topicId),
        eq(adCampaigns.status, "active")
      ))
      .limit(1);
    return result[0];
  }

  async recordAdImpression(campaignId: string, userId: string, conversationId: string | undefined, type: string): Promise<void> {
    await db.insert(adImpressions).values({
      campaignId,
      userId,
      conversationId,
      type,
    });

    // Update spent amount for impressions
    if (type === "impression") {
      const campaign = await db.select().from(adCampaigns).where(eq(adCampaigns.id, campaignId)).limit(1);
      if (campaign[0]) {
        const newSpent = parseFloat(campaign[0].spentAmount) + parseFloat(campaign[0].costPerImpression);
        await db
          .update(adCampaigns)
          .set({ spentAmount: newSpent.toFixed(2) })
          .where(eq(adCampaigns.id, campaignId));
      }
    }
  }

  async createAdvertiser(data: InsertAdvertiser): Promise<Advertiser> {
    const result = await db.insert(advertisers).values(data).returning();
    return result[0];
  }

  async getAdvertiserByEmail(email: string): Promise<Advertiser | undefined> {
    const result = await db.select().from(advertisers).where(eq(advertisers.email, email)).limit(1);
    return result[0];
  }

  async getAdvertiserByUserId(userId: string): Promise<Advertiser | undefined> {
    const result = await db.select().from(advertisers).where(eq(advertisers.userId, userId)).limit(1);
    return result[0];
  }

  async getAdvertiserCampaigns(advertiserId: string): Promise<AdCampaignWithStats[]> {
    const campaigns = await db
      .select()
      .from(adCampaigns)
      .where(eq(adCampaigns.advertiserId, advertiserId))
      .orderBy(desc(adCampaigns.createdAt));

    const results: AdCampaignWithStats[] = [];
    for (const campaign of campaigns) {
      const impressions = await db
        .select({ count: count() })
        .from(adImpressions)
        .where(and(eq(adImpressions.campaignId, campaign.id), eq(adImpressions.type, "impression")));
      
      const clicks = await db
        .select({ count: count() })
        .from(adImpressions)
        .where(and(eq(adImpressions.campaignId, campaign.id), eq(adImpressions.type, "click")));
      
      const topic = await this.getAdTopic(campaign.topicId);

      results.push({
        ...campaign,
        impressionCount: impressions[0]?.count || 0,
        clickCount: clicks[0]?.count || 0,
        topic,
      });
    }

    return results;
  }

  async createAdCampaign(data: Omit<InsertAdCampaign, 'spentAmount' | 'status'>): Promise<AdCampaign> {
    const result = await db.insert(adCampaigns).values({
      ...data,
      status: "draft",
      spentAmount: "0.00",
    }).returning();
    return result[0];
  }

  async getCampaignAnalytics(campaignId: string): Promise<{ impressions: number; clicks: number; spent: string; ctr: number }> {
    const impressions = await db
      .select({ count: count() })
      .from(adImpressions)
      .where(and(eq(adImpressions.campaignId, campaignId), eq(adImpressions.type, "impression")));
    
    const clicks = await db
      .select({ count: count() })
      .from(adImpressions)
      .where(and(eq(adImpressions.campaignId, campaignId), eq(adImpressions.type, "click")));
    
    const campaign = await db.select().from(adCampaigns).where(eq(adCampaigns.id, campaignId)).limit(1);
    
    const impressionCount = impressions[0]?.count || 0;
    const clickCount = clicks[0]?.count || 0;
    const ctr = impressionCount > 0 ? (clickCount / impressionCount) * 100 : 0;

    return {
      impressions: impressionCount,
      clicks: clickCount,
      spent: campaign[0]?.spentAmount || "0.00",
      ctr: Math.round(ctr * 100) / 100,
    };
  }

  async updateCampaignStatus(campaignId: string, status: string): Promise<AdCampaign> {
    const result = await db
      .update(adCampaigns)
      .set({ status })
      .where(eq(adCampaigns.id, campaignId))
      .returning();
    return result[0];
  }

  async createAdPayment(data: Omit<InsertAdPayment, 'status'>): Promise<AdPayment> {
    const result = await db.insert(adPayments).values({
      ...data,
      status: "pending",
    }).returning();
    return result[0];
  }

  async getWallet(userId: string): Promise<Wallet | undefined> {
    const result = await db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1);
    return result[0];
  }

  async updateWalletBalance(userId: string, amountChange: number): Promise<void> {
    const wallet = await this.getOrCreateWallet(userId);
    const newBalance = parseFloat(wallet.balance) + amountChange;
    await db
      .update(wallets)
      .set({ balance: newBalance.toFixed(2) })
      .where(eq(wallets.userId, userId));
  }
}

export const storage = new DatabaseStorage();
