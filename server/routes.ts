import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { db } from "./db";
import { ObjectStorageService, ObjectNotFoundError } from "./objectStorage";
import { insertUserSchema, insertConversationSchema, insertMessageSchema, insertPaymentSchema, insertFriendRequestSchema, insertStorySchema, insertErrorReportSchema, type FriendRequest, groupMembers, users, adTopics } from "@shared/schema";
import { eq, and, lt } from "drizzle-orm";
import { wsService } from "./websocket";
import bcrypt from "bcryptjs";

// Simple in-memory rate limiter
const rateLimitStore = new Map<string, { count: number; resetAt: number }>();
function rateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const record = rateLimitStore.get(key);
  if (!record || now > record.resetAt) {
    rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
    return false; // not limited
  }
  record.count++;
  if (record.count > maxRequests) return true; // limited
  return false;
}

export async function registerRoutes(app: Express): Promise<Server> {
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString(), cors: "enabled" });
  });

  const userIdToLocalId = new Map<string, string>();
  const localIdToUserId = new Map<string, string>();

  // Protect all moderation/admin endpoints with a shared secret header.
  // If ADMIN_SECRET is not configured, deny access by default (fail closed).
  app.use("/api/admin", (req, res, next) => {
    const providedSecret = req.headers["x-admin-secret"] as string | undefined;
    const expectedSecret = process.env.ADMIN_SECRET;
    if (!expectedSecret || !providedSecret || providedSecret !== expectedSecret) {
      return res.status(403).json({ error: "Admin authentication required" });
    }
    next();
  });

  // Enforce account bans across the API (moderation - Apple Guideline 2.1)
  app.use("/api", async (req, res, next) => {
    if (req.path.startsWith("/admin") || req.path === "/health" || req.path.startsWith("/auth/")) {
      return next();
    }
    const headerUserId = req.headers["x-user-id"] as string | undefined;
    if (!headerUserId) return next();
    try {
      const mappedId = localIdToUserId.get(headerUserId) || headerUserId;
      const user = await storage.getUser(mappedId);
      if (user?.isBanned) {
        return res.status(403).json({ error: "This account has been suspended for violating our community guidelines." });
      }
    } catch {
      // If lookup fails, don't block the request here - individual routes will handle auth
    }
    next();
  });

  // Helper to resolve user ID from header (handles both local IDs and database IDs)
  async function resolveUserId(headerUserId: string | undefined): Promise<string | null> {
    if (!headerUserId) return null;
    
    // Check if it's a mapped local ID first (for anonymous users)
    if (localIdToUserId.has(headerUserId)) {
      return localIdToUserId.get(headerUserId)!;
    }
    
    // Otherwise check if it's a valid database ID (for authenticated users)
    const user = await storage.getUser(headerUserId);
    return user ? user.id : null;
  }

  async function applyLastSeenVisibility<T extends { lastSeen?: Date | string | null; lastSeenVisibility?: string | null; id: string }>(
    user: T,
    requesterId: string | null
  ): Promise<T> {
    const vis = user.lastSeenVisibility;
    if (vis === "nobody") {
      return { ...user, lastSeen: null };
    }
    if (vis === "contacts") {
      if (!requesterId) return { ...user, lastSeen: null };
      const friends = await storage.areFriends(requesterId, user.id);
      if (!friends) return { ...user, lastSeen: null };
    }
    return user;
  }

  // Cleanup old anonymous users every hour
  setInterval(async () => {
    try {
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      // Optimized: query only inactive anonymous users directly instead of loading all users
      const inactiveAnon = await db.select({ id: users.id, displayName: users.displayName })
        .from(users)
        .where(and(
          eq(users.isAnonymous, true),
          lt(users.lastSeen, oneDayAgo)
        ));
      
      for (const user of inactiveAnon) {
        if (user.displayName.startsWith('user_')) {
          console.log(`Cleaning up inactive anonymous user: ${user.displayName}`);
          await storage.deleteUser(user.id);
          
          // Also clean up from in-memory maps
          const localId = userIdToLocalId.get(user.id);
          if (localId) {
            localIdToUserId.delete(localId);
            userIdToLocalId.delete(user.id);
          }
        }
      }
    } catch (error) {
      console.error('Error cleaning up anonymous users:', error);
    }
  }, 60 * 60 * 1000); // Run every hour

  // Get TURN server credentials from Metered.ca
  app.get("/api/turn-credentials", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const apiKey = process.env.METERED_TURN_API_KEY;
      if (!apiKey) {
        console.error("METERED_TURN_API_KEY not configured");
        return res.status(500).json({ error: "TURN server not configured" });
      }

      const response = await fetch(
        `https://talkonce.metered.live/api/v1/turn/credentials?apiKey=${apiKey}`
      );

      if (!response.ok) {
        console.error("Failed to fetch TURN credentials:", response.status);
        return res.status(500).json({ error: "Failed to fetch TURN credentials" });
      }

      const iceServers = await response.json();
      res.json({ iceServers });
    } catch (error) {
      console.error("Error fetching TURN credentials:", error);
      res.status(500).json({ error: "Failed to fetch TURN credentials" });
    }
  });

  // Validate if a user ID exists in database
  app.post("/api/auth/validate", async (req, res) => {
    try {
      const { userId } = req.body;
      
      if (!userId) {
        return res.status(400).json({ error: "User ID required" });
      }

      const userWithNft = await storage.getUserWithNft(userId);
      if (!userWithNft) {
        return res.status(404).json({ error: "User not found" });
      }

      if (userWithNft.isBanned) {
        return res.status(403).json({ error: "This account has been suspended for violating our community guidelines." });
      }

      // Update online status and last seen
      await storage.updateUserOnlineStatus(userWithNft.id, true);

      // CRITICAL: Add user back to in-memory maps so subsequent API calls work
      const localUserId = req.headers["x-user-id"] as string;
      if (localUserId) {
        userIdToLocalId.set(userWithNft.id, localUserId);
        localIdToUserId.set(localUserId, userWithNft.id);
      }

      const { passwordHash, ...userWithoutPassword } = userWithNft;
      res.json(userWithoutPassword);
    } catch (error) {
      console.error("Error validating user:", error);
      res.status(404).json({ error: "User not found" });
    }
  });

  app.post("/api/users/init", async (req, res) => {
    try {
      const { displayName, avatarColor } = req.body;

      const localUserId = req.headers["x-user-id"] as string;
      if (!localUserId) {
        return res.status(400).json({ error: "User ID required" });
      }

      let dbUser = localIdToUserId.has(localUserId)
        ? await storage.getUser(localIdToUserId.get(localUserId)!)
        : undefined;

      if (!dbUser) {
        dbUser = await storage.createUser({
          displayName,
          avatarColor,
        });
        userIdToLocalId.set(dbUser.id, localUserId);
        localIdToUserId.set(localUserId, dbUser.id);
      }

      await storage.updateUserOnlineStatus(dbUser.id, true);

      res.json(dbUser);
    } catch (error) {
      console.error("Error initializing user:", error);
      res.status(500).json({ error: "Failed to initialize user" });
    }
  });

  app.post("/api/auth/signup", async (req, res) => {
    try {
      const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
      if (rateLimit(`signup:${ip}`, 5, 15 * 60 * 1000)) {
        return res.status(429).json({ error: "Too many signup attempts. Please try again later." });
      }

      const { username, password } = req.body;

      if (!username || !password) {
        return res.status(400).json({ error: "Username and password are required" });
      }

      if (password.length < 8) {
        return res.status(400).json({ error: "Password must be at least 8 characters long" });
      }

      if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
        return res.status(400).json({ error: "Password must contain at least one letter and one number" });
      }

      const existingUser = await storage.getUserByDisplayName(username);
      if (existingUser) {
        return res.status(400).json({ error: "Username already taken" });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const avatarColor = `${Math.floor(Math.random() * 360)} ${70 + Math.floor(Math.random() * 20)}% ${40 + Math.floor(Math.random() * 30)}%`;

      const user = await storage.createAuthUser(null, username, passwordHash, avatarColor);
      
      const localUserId = req.headers["x-user-id"] as string;
      if (localUserId) {
        userIdToLocalId.set(user.id, localUserId);
        localIdToUserId.set(localUserId, user.id);
      }

      const { passwordHash: _, ...userWithoutPassword } = user;
      res.json(userWithoutPassword);
    } catch (error) {
      console.error("Error in signup:", error);
      res.status(500).json({ error: "Failed to create account" });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    try {
      const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
      if (rateLimit(`login:${ip}`, 10, 15 * 60 * 1000)) {
        return res.status(429).json({ error: "Too many login attempts. Please try again later." });
      }

      const { username, password } = req.body;

      if (!username || !password) {
        return res.status(400).json({ error: "Username and password are required" });
      }

      const user = await storage.getUserByDisplayName(username);
      if (!user || !user.passwordHash) {
        return res.status(401).json({ error: "Invalid username or password" });
      }

      const isValidPassword = await bcrypt.compare(password, user.passwordHash);
      if (!isValidPassword) {
        return res.status(401).json({ error: "Invalid username or password" });
      }

      if (user.isBanned) {
        return res.status(403).json({ error: "This account has been suspended for violating our community guidelines." });
      }

      const localUserId = req.headers["x-user-id"] as string;
      if (localUserId) {
        userIdToLocalId.set(user.id, localUserId);
        localIdToUserId.set(localUserId, user.id);
      }

      await storage.updateUserOnlineStatus(user.id, true);

      // Fetch user with NFT data
      const userWithNft = await storage.getUserWithNft(user.id);
      const { passwordHash: _, ...userWithoutPassword } = userWithNft || user;
      res.json(userWithoutPassword);
    } catch (error) {
      console.error("Error in login:", error);
      res.status(500).json({ error: "Failed to log in" });
    }
  });

  app.get("/api/users", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const requesterId = await resolveUserId(headerUserId);

      const allUsers = await storage.getAllUsers();
      const result = await Promise.all(allUsers.map(async ({ passwordHash, ...user }) => {
        return applyLastSeenVisibility(user, requesterId);
      }));
      res.json(result);
    } catch (error) {
      console.error("Error fetching users:", error);
      res.status(500).json({ error: "Failed to fetch users" });
    }
  });

  app.get("/api/users/search", async (req, res) => {
    try {
      const query = req.query.q as string;
      if (!query || query.trim().length < 2) {
        return res.json([]);
      }

      const headerUserId = req.headers["x-user-id"] as string;
      const requesterId = await resolveUserId(headerUserId);
      
      const foundUsers = await storage.searchUsers(query.trim());
      const result = await Promise.all(foundUsers.map(async ({ passwordHash, ...user }) => {
        return applyLastSeenVisibility(user, requesterId);
      }));
      res.json(result);
    } catch (error) {
      console.error("Error searching users:", error);
      res.status(500).json({ error: "Failed to search users" });
    }
  });

  // Permanent account deletion for authenticated (email) users — Apple Guideline 5.1.1(v)
  app.delete("/api/user", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      if (user.isAnonymous) {
        return res.status(400).json({ error: "Use the anonymous delete endpoint instead" });
      }

      await storage.deleteUser(userId);
      userIdToLocalId.delete(userId);
      localIdToUserId.delete(headerUserId);

      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting account:", error);
      res.status(500).json({ error: "Failed to delete account" });
    }
  });

  app.delete("/api/users/anonymous", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const user = await storage.getUser(userId);
      
      if (!user || !user.isAnonymous) {
        return res.status(400).json({ error: "Not an anonymous user" });
      }

      await storage.deleteUser(userId);
      userIdToLocalId.delete(userId);
      localIdToUserId.delete(headerUserId);

      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting anonymous user:", error);
      res.status(500).json({ error: "Failed to delete user" });
    }
  });

  app.patch("/api/users/:userId/public-key", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { userId } = req.params;
      const { publicKey } = req.body;

      // Ensure users can only update their own public key
      const resolvedTargetId = await resolveUserId(userId);
      if (!resolvedTargetId || resolvedTargetId !== currentUserId) {
        return res.status(403).json({ error: "Forbidden: cannot update another user's public key" });
      }

      if (!publicKey) {
        return res.status(400).json({ error: "Public key is required" });
      }

      const user = await storage.getUser(resolvedTargetId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      await storage.updateUserPublicKey(resolvedTargetId, publicKey);

      res.json({ success: true });
    } catch (error) {
      console.error("Error updating public key:", error);
      res.status(500).json({ error: "Failed to update public key" });
    }
  });

  app.patch("/api/user/privacy", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const { lastSeenVisibility, readReceiptsEnabled } = req.body;
      const updates: { lastSeenVisibility?: string; readReceiptsEnabled?: boolean } = {};
      if (lastSeenVisibility !== undefined && ["everyone", "contacts", "nobody"].includes(lastSeenVisibility)) {
        updates.lastSeenVisibility = lastSeenVisibility;
      }
      if (readReceiptsEnabled !== undefined && typeof readReceiptsEnabled === "boolean") {
        updates.readReceiptsEnabled = readReceiptsEnabled;
      }

      if (Object.keys(updates).length > 0) {
        await db.update(users).set(updates).where(eq(users.id, userId));
      }

      res.json({ success: true });
    } catch (error) {
      console.error("Error updating privacy settings:", error);
      res.status(500).json({ error: "Failed to update privacy settings" });
    }
  });

  app.post("/api/user/qp-address", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const { address } = req.body;
      if (!address || !/^[0-9a-f]{64}$/i.test(address)) {
        return res.status(400).json({ error: "Invalid QP address: must be 64-character hex string" });
      }

      await storage.updateUserQpAddress(userId, address.toLowerCase());
      res.json({ success: true });
    } catch (error) {
      console.error("Error saving QP address:", error);
      res.status(500).json({ error: "Failed to save QP address" });
    }
  });

  app.get("/api/user/:userId/qp-address", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const requesterId = await resolveUserId(headerUserId);
      if (!requesterId) return res.status(401).json({ error: "Unauthorized" });

      const targetId = await resolveUserId(req.params.userId);
      if (!targetId) return res.status(404).json({ error: "User not found" });

      const qpAddress = await storage.getUserQpAddress(targetId);
      res.json({ qpAddress });
    } catch (error) {
      console.error("Error fetching QP address:", error);
      res.status(500).json({ error: "Failed to fetch QP address" });
    }
  });

  app.get("/api/conversations", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.json([]);
      }
      const convos = await storage.getUserConversations(userId);
      const filtered = await Promise.all(convos.map(async (convo) => {
        if (convo.otherUser) {
          const filteredUser = await applyLastSeenVisibility(convo.otherUser, userId);
          return { ...convo, otherUser: filteredUser };
        }
        return convo;
      }));
      res.json(filtered);
    } catch (error) {
      console.error("Error fetching conversations:", error);
      res.status(500).json({ error: "Failed to fetch conversations" });
    }
  });

  app.post("/api/conversations", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { otherUserId } = req.body;

      const areFriends = await storage.areFriends(currentUserId, otherUserId);
      if (!areFriends) {
        return res.status(403).json({ error: "Can only chat with friends" });
      }

      let conversation = await storage.getConversationByUsers(currentUserId, otherUserId);

      if (!conversation) {
        conversation = await storage.createConversation({
          user1Id: currentUserId,
          user2Id: otherUserId,
        });
      }

      res.json(conversation);
    } catch (error) {
      console.error("Error creating conversation:", error);
      res.status(500).json({ error: "Failed to create conversation" });
    }
  });

  app.get("/api/messages/:conversationId", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const requesterId = await resolveUserId(headerUserId);
      const { conversationId } = req.params;
      const msgs = await storage.getConversationMessages(conversationId);
      const filtered = await Promise.all(msgs.map(async (msg) => {
        const filteredSender = await applyLastSeenVisibility(msg.sender, requesterId);
        return { ...msg, sender: filteredSender };
      }));
      res.json(filtered);
    } catch (error) {
      console.error("Error fetching messages:", error);
      res.status(500).json({ error: "Failed to fetch messages" });
    }
  });

  app.post("/api/messages", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const messageData = insertMessageSchema.parse({
        ...req.body,
        senderId: currentUserId,
      });

      // Check channel mode restrictions for group messages
      const conversation = await storage.getConversation(messageData.conversationId);
      if (conversation && conversation.isGroup && conversation.groupId) {
        const group = await storage.getGroup(conversation.groupId);
        if (group && group.isChannelMode) {
          // In channel mode, only admins can send messages
          const isAdmin = await storage.isGroupAdmin(conversation.groupId, currentUserId);
          if (!isAdmin) {
            return res.status(403).json({ error: "Only admins can post in this channel" });
          }
        }

        // Check if user is muted or banned
        const memberStatus = await db.select()
          .from(groupMembers)
          .where(and(
            eq(groupMembers.groupId, conversation.groupId),
            eq(groupMembers.userId, currentUserId)
          ))
          .limit(1);

        if (memberStatus.length > 0) {
          if (memberStatus[0].isBanned) {
            return res.status(403).json({ error: "You are banned from this group" });
          }
          if (memberStatus[0].isMuted) {
            return res.status(403).json({ error: "You are muted in this group" });
          }
        }
      }

      // For DM conversations, check if either user has blocked the other
      if (conversation && !conversation.isGroup) {
        const recipientId = conversation.user1Id === currentUserId
          ? conversation.user2Id
          : conversation.user1Id;
        if (recipientId) {
          const blockedBySender = await storage.isUserBlocked(currentUserId, recipientId);
          const blockedByRecipient = await storage.isUserBlocked(recipientId, currentUserId);
          if (blockedBySender || blockedByRecipient) {
            return res.status(403).json({ error: "Cannot send message to this user" });
          }
        }
      }

      const message = await storage.createMessage(messageData);

      if (conversation && !conversation.isGroup) {
        // For 1-on-1 conversations
        const recipientId = conversation.user1Id === currentUserId
          ? conversation.user2Id
          : conversation.user1Id;

        if (recipientId) {
          // Always attempt WS delivery — sendToUser handles missing/closed connections gracefully
          wsService.notifyNewMessage(conversation.id, currentUserId, recipientId, message);
        }
      } else if (conversation && conversation.isGroup && conversation.groupId) {
        // For group conversations
        const members = await storage.getGroupMembers(conversation.groupId);
        const memberIds = members.map(m => m.id);
        wsService.notifyGroupMessage(conversation.id, currentUserId, memberIds, message);
      }

      res.json(message);
    } catch (error) {
      console.error("Error creating message:", error);
      res.status(500).json({ error: "Failed to create message" });
    }
  });

  // ============ MESSAGE FEATURES ============

  // Edit a message
  app.patch("/api/messages/:messageId", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) return res.status(401).json({ error: "Unauthorized" });
      const { messageId } = req.params;
      const { content } = req.body;
      if (!content || typeof content !== "string") return res.status(400).json({ error: "Content required" });
      const msg = await storage.getMessage(messageId);
      if (!msg) return res.status(404).json({ error: "Message not found" });
      if (msg.senderId !== currentUserId) return res.status(403).json({ error: "Cannot edit others' messages" });
      const updated = await storage.editMessage(messageId, content);
      // Notify conversation participants
      const conversation = await storage.getConversation(msg.conversationId);
      if (conversation) {
        const editPayload = { type: "message_edited", messageId, content, editedAt: new Date(), conversationId: msg.conversationId };
        if (!conversation.isGroup) {
          const recipientId = conversation.user1Id === currentUserId ? conversation.user2Id : conversation.user1Id;
          if (recipientId) wsService.sendToUser(recipientId, editPayload);
        } else if (conversation.groupId) {
          const members = await storage.getGroupMembers(conversation.groupId);
          members.forEach(m => { if (m.id !== currentUserId) wsService.sendToUser(m.id, editPayload); });
        }
      }
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to edit message" });
    }
  });

  // Add a reaction to a message
  app.post("/api/messages/:messageId/reactions", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) return res.status(401).json({ error: "Unauthorized" });
      const { messageId } = req.params;
      const { emoji } = req.body;
      if (!emoji) return res.status(400).json({ error: "Emoji required" });
      await storage.addReaction(messageId, currentUserId, emoji);
      const reactions = await storage.getMessageReactions(messageId);
      const msg = await storage.getMessage(messageId);
      if (msg) {
        const conversation = await storage.getConversation(msg.conversationId);
        if (conversation) {
          const payload = { type: "message_reaction", messageId, reactions };
          if (!conversation.isGroup) {
            const recipientId = conversation.user1Id === currentUserId ? conversation.user2Id : conversation.user1Id;
            if (recipientId) wsService.sendToUser(recipientId, payload);
            wsService.sendToUser(currentUserId, payload);
          } else if (conversation.groupId) {
            const members = await storage.getGroupMembers(conversation.groupId);
            members.forEach(m => wsService.sendToUser(m.id, payload));
          }
        }
      }
      res.json({ reactions });
    } catch (error) {
      res.status(500).json({ error: "Failed to add reaction" });
    }
  });

  // Remove a reaction from a message
  app.delete("/api/messages/:messageId/reactions/:emoji", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) return res.status(401).json({ error: "Unauthorized" });
      const { messageId, emoji } = req.params;
      await storage.removeReaction(messageId, currentUserId, decodeURIComponent(emoji));
      const reactions = await storage.getMessageReactions(messageId);
      const msg = await storage.getMessage(messageId);
      if (msg) {
        const conversation = await storage.getConversation(msg.conversationId);
        if (conversation) {
          const payload = { type: "message_reaction", messageId, reactions };
          if (!conversation.isGroup) {
            const recipientId = conversation.user1Id === currentUserId ? conversation.user2Id : conversation.user1Id;
            if (recipientId) wsService.sendToUser(recipientId, payload);
            wsService.sendToUser(currentUserId, payload);
          } else if (conversation.groupId) {
            const members = await storage.getGroupMembers(conversation.groupId);
            members.forEach(m => wsService.sendToUser(m.id, payload));
          }
        }
      }
      res.json({ reactions });
    } catch (error) {
      res.status(500).json({ error: "Failed to remove reaction" });
    }
  });

  // Report a specific message
  app.post("/api/messages/:messageId/report", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) return res.status(401).json({ error: "Unauthorized" });
      const { messageId } = req.params;
      const { reason } = req.body;
      if (!reason) return res.status(400).json({ error: "Reason is required" });
      const msg = await storage.getMessage(messageId);
      if (!msg) return res.status(404).json({ error: "Message not found" });
      await storage.createUserReport(currentUserId, msg.senderId, reason, `Reported message ID: ${messageId}`, msg.conversationId);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to report message" });
    }
  });

  // Pin / unpin a message in a conversation
  app.put("/api/conversations/:conversationId/pin", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) return res.status(401).json({ error: "Unauthorized" });
      const { conversationId } = req.params;
      const { messageId } = req.body; // null to unpin
      await storage.pinMessage(conversationId, messageId ?? null);
      // Notify participants
      const conversation = await storage.getConversation(conversationId);
      if (conversation) {
        const payload = { type: "message_pinned", conversationId, messageId: messageId ?? null };
        if (!conversation.isGroup) {
          const recipientId = conversation.user1Id === currentUserId ? conversation.user2Id : conversation.user1Id;
          if (recipientId) wsService.sendToUser(recipientId, payload);
        } else if (conversation.groupId) {
          const members = await storage.getGroupMembers(conversation.groupId);
          members.forEach(m => { if (m.id !== currentUserId) wsService.sendToUser(m.id, payload); });
        }
      }
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to pin message" });
    }
  });

  // Search messages in a conversation
  app.get("/api/conversations/:conversationId/messages/search", async (req, res) => {
    try {
      const { conversationId } = req.params;
      const { q } = req.query;
      if (!q || typeof q !== "string" || q.trim().length < 1) return res.json([]);
      const headerUserId = req.headers["x-user-id"] as string;
      const requesterId = await resolveUserId(headerUserId);
      const results = await storage.searchMessages(conversationId, q.trim());
      const filtered = await Promise.all(results.map(async (msg) => {
        const filteredSender = await applyLastSeenVisibility(msg.sender, requesterId);
        return { ...msg, sender: filteredSender };
      }));
      res.json(filtered);
    } catch (error) {
      res.status(500).json({ error: "Failed to search messages" });
    }
  });

  // Mark messages as read
  app.post("/api/conversations/:conversationId/read", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) return res.status(401).json({ error: "Unauthorized" });
      const { conversationId } = req.params;

      const currentUserData = await storage.getUser(currentUserId);
      if (currentUserData && currentUserData.readReceiptsEnabled === false) {
        return res.json({ success: true });
      }

      const conversation = await storage.getConversation(conversationId);
      if (conversation && !conversation.isGroup) {
        const senderId = conversation.user1Id === currentUserId ? conversation.user2Id : conversation.user1Id;
        if (senderId) {
          const senderData = await storage.getUser(senderId);
          if (senderData && senderData.readReceiptsEnabled === false) {
            return res.json({ success: true });
          }
          await storage.markMessagesAsRead(conversationId, senderId);
          wsService.sendToUser(senderId, { type: "messages_read", conversationId, readBy: currentUserId });
        }
      }
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to mark as read" });
    }
  });

  // ============ CHAT MANAGEMENT FEATURES ============

  // Block a user
  app.post("/api/users/:userId/block", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { userId: blockedUserId } = req.params;

      await storage.blockUser(currentUserId, blockedUserId);
      // Notify all connected clients (admins) that a new moderation report was created
      wsService.broadcast({ type: "new_report", blockerId: currentUserId, blockedId: blockedUserId });
      res.json({ success: true, message: "User blocked" });
    } catch (error) {
      console.error("Error blocking user:", error);
      res.status(500).json({ error: "Failed to block user" });
    }
  });

  // Unblock a user
  app.delete("/api/users/:userId/block", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { userId: blockedUserId } = req.params;

      await storage.unblockUser(currentUserId, blockedUserId);
      res.json({ success: true, message: "User unblocked" });
    } catch (error) {
      console.error("Error unblocking user:", error);
      res.status(500).json({ error: "Failed to unblock user" });
    }
  });

  // Get blocked users list
  app.get("/api/blocked-users", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const blockedUsers = await storage.getBlockedUsers(currentUserId);
      res.json(blockedUsers);
    } catch (error) {
      console.error("Error getting blocked users:", error);
      res.status(500).json({ error: "Failed to get blocked users" });
    }
  });

  // Check if user is blocked
  app.get("/api/users/:userId/blocked", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { userId: otherUserId } = req.params;

      const isBlocked = await storage.isUserBlocked(currentUserId, otherUserId);
      res.json({ isBlocked });
    } catch (error) {
      console.error("Error checking block status:", error);
      res.status(500).json({ error: "Failed to check block status" });
    }
  });

  // Mute a conversation
  app.post("/api/conversations/:conversationId/mute", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { conversationId } = req.params;
      const { mutedUntil } = req.body; // null = forever, or ISO timestamp

      await storage.muteConversation(currentUserId, conversationId, mutedUntil ? new Date(mutedUntil) : null);
      res.json({ success: true, message: "Conversation muted" });
    } catch (error) {
      console.error("Error muting conversation:", error);
      res.status(500).json({ error: "Failed to mute conversation" });
    }
  });

  // Unmute a conversation
  app.delete("/api/conversations/:conversationId/mute", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { conversationId } = req.params;

      await storage.unmuteConversation(currentUserId, conversationId);
      res.json({ success: true, message: "Conversation unmuted" });
    } catch (error) {
      console.error("Error unmuting conversation:", error);
      res.status(500).json({ error: "Failed to unmute conversation" });
    }
  });

  // Add conversation to favorites
  app.post("/api/conversations/:conversationId/favorite", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { conversationId } = req.params;

      await storage.addFavoriteConversation(currentUserId, conversationId);
      res.json({ success: true, message: "Added to favorites" });
    } catch (error) {
      console.error("Error adding to favorites:", error);
      res.status(500).json({ error: "Failed to add to favorites" });
    }
  });

  // Remove conversation from favorites
  app.delete("/api/conversations/:conversationId/favorite", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { conversationId } = req.params;

      await storage.removeFavoriteConversation(currentUserId, conversationId);
      res.json({ success: true, message: "Removed from favorites" });
    } catch (error) {
      console.error("Error removing from favorites:", error);
      res.status(500).json({ error: "Failed to remove from favorites" });
    }
  });

  // Clear all messages in a conversation (for current user only)
  app.delete("/api/conversations/:conversationId/messages", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { conversationId } = req.params;

      // For now, we delete all messages - in future could do per-user clearing
      await storage.clearConversationMessages(conversationId);
      res.json({ success: true, message: "Chat cleared" });
    } catch (error) {
      console.error("Error clearing chat:", error);
      res.status(500).json({ error: "Failed to clear chat" });
    }
  });

  // Delete entire conversation
  app.delete("/api/conversations/:conversationId", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { conversationId } = req.params;

      await storage.deleteConversation(conversationId);
      res.json({ success: true, message: "Conversation deleted" });
    } catch (error) {
      console.error("Error deleting conversation:", error);
      res.status(500).json({ error: "Failed to delete conversation" });
    }
  });

  // Report a user
  app.post("/api/users/:userId/report", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { userId: reportedUserId } = req.params;
      const { reason, description, conversationId } = req.body;

      if (!reason) {
        return res.status(400).json({ error: "Reason is required" });
      }

      await storage.createUserReport(currentUserId, reportedUserId, reason, description, conversationId);
      res.json({ success: true, message: "Report submitted" });
    } catch (error) {
      console.error("Error reporting user:", error);
      res.status(500).json({ error: "Failed to submit report" });
    }
  });

  // Get conversation settings (muted, favorite status)
  app.get("/api/conversations/:conversationId/settings", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { conversationId } = req.params;

      const settings = await storage.getConversationSettings(currentUserId, conversationId);
      res.json(settings);
    } catch (error) {
      console.error("Error getting conversation settings:", error);
      res.status(500).json({ error: "Failed to get conversation settings" });
    }
  });

  // Get all conversation settings for user (bulk)
  app.get("/api/conversations/settings", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      // Get user's conversations first
      const userConversations = await storage.getUserConversations(currentUserId);
      
      // Get settings for each conversation (including block status)
      const settingsMap: Record<string, { isMuted: boolean; isFavorite: boolean; isBlocked: boolean }> = {};
      
      for (const conv of userConversations) {
        const settings = await storage.getConversationSettings(currentUserId, conv.id);
        // Check if the other user is blocked (for DM conversations)
        let isBlocked = false;
        if (!conv.isGroup && conv.otherUser) {
          isBlocked = await storage.isUserBlocked(currentUserId, conv.otherUser.id);
        }
        settingsMap[conv.id] = { 
          isMuted: settings.isMuted, 
          isFavorite: settings.isFavorite,
          isBlocked
        };
      }
      
      res.json(settingsMap);
    } catch (error) {
      console.error("Error getting all conversation settings:", error);
      res.status(500).json({ error: "Failed to get conversation settings" });
    }
  });

  // ============ END CHAT MANAGEMENT FEATURES ============

  app.post("/api/payments", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const paymentData = insertPaymentSchema.parse({
        ...req.body,
        fromUserId: currentUserId,
      });

      const payment = await storage.createPayment(paymentData);

      res.json(payment);
    } catch (error) {
      console.error("Error creating payment:", error);
      res.status(500).json({ error: "Failed to create payment" });
    }
  });

  app.post("/api/friend-requests", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { username } = req.body;

      if (!username) {
        return res.status(400).json({ error: "Username is required" });
      }

      const receiver = await storage.getUserByDisplayName(username);
      if (!receiver) {
        return res.status(404).json({ error: "User not found" });
      }

      if (receiver.id === currentUserId) {
        return res.status(400).json({ error: "Cannot send friend request to yourself" });
      }

      const alreadyFriends = await storage.areFriends(currentUserId, receiver.id);
      if (alreadyFriends) {
        return res.status(400).json({ error: "Already friends with this user" });
      }

      // Check if either user has blocked the other
      const blockedBySender = await storage.isUserBlocked(currentUserId, receiver.id);
      const blockedByReceiver = await storage.isUserBlocked(receiver.id, currentUserId);
      if (blockedBySender || blockedByReceiver) {
        return res.status(403).json({ error: "Cannot send friend request to this user" });
      }

      const friendRequest = await storage.createFriendRequest({
        senderId: currentUserId,
        receiverId: receiver.id,
      });

      res.json(friendRequest);
    } catch (error) {
      console.error("Error creating friend request:", error);
      res.status(500).json({ error: "Failed to send friend request" });
    }
  });

  app.get("/api/friend-requests", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const requests = await storage.getFriendRequestsByUser(currentUserId);

      const requestsWithUsers = await Promise.all(
        requests.map(async (fr) => {
          const sender = await storage.getUser(fr.senderId);
          const receiver = await storage.getUser(fr.receiverId);
          return {
            ...fr,
            sender: sender ? await applyLastSeenVisibility(sender, currentUserId) : sender,
            receiver: receiver ? await applyLastSeenVisibility(receiver, currentUserId) : receiver,
          };
        })
      );

      res.json(requestsWithUsers);
    } catch (error) {
      console.error("Error fetching friend requests:", error);
      res.status(500).json({ error: "Failed to fetch friend requests" });
    }
  });

  app.patch("/api/friend-requests/:id", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { status } = req.body;
      if (!status || !["accepted", "declined"].includes(status)) {
        return res.status(400).json({ error: "Invalid status" });
      }

      const updatedRequest = await storage.updateFriendRequestStatus(req.params.id, status);
      res.json(updatedRequest);
    } catch (error) {
      console.error("Error updating friend request:", error);
      res.status(500).json({ error: "Failed to update friend request" });
    }
  });

  app.get("/api/friends", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const friends = await storage.getFriendsList(currentUserId);
      const friendsWithoutPasswords = await Promise.all(
        friends.map(async ({ passwordHash, ...friend }) => {
          return applyLastSeenVisibility(friend, currentUserId);
        })
      );

      res.json(friendsWithoutPasswords);
    } catch (error) {
      console.error("Error fetching friends:", error);
      res.status(500).json({ error: "Failed to fetch friends" });
    }
  });

  app.post("/api/objects/upload", async (req, res) => {
    try {
      const objectStorageService = new ObjectStorageService();
      const uploadURL = await objectStorageService.getObjectEntityUploadURL();
      res.json({ uploadURL });
    } catch (error) {
      console.error("Error getting upload URL:", error);
      res.status(500).json({ error: "Failed to get upload URL" });
    }
  });

  app.put("/api/message-images", async (req, res) => {
    try {
      if (!req.body.imageURL) {
        return res.status(400).json({ error: "imageURL is required" });
      }

      const objectStorageService = new ObjectStorageService();
      const objectPath = objectStorageService.normalizeObjectEntityPath(req.body.imageURL);

      res.status(200).json({ objectPath });
    } catch (error) {
      console.error("Error setting message image:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  app.get("/objects/:objectPath(*)", async (req, res) => {
    const objectStorageService = new ObjectStorageService();
    try {
      const objectFile = await objectStorageService.getObjectEntityFile(req.path);
      objectStorageService.downloadObject(objectFile, res);
    } catch (error) {
      console.error("Error fetching object:", error);
      if (error instanceof ObjectNotFoundError) {
        return res.sendStatus(404);
      }
      return res.sendStatus(500);
    }
  });

  app.get("/api/wallet", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const wallet = await storage.getOrCreateWallet(userId);
      res.json(wallet);
    } catch (error) {
      console.error("Error fetching wallet:", error);
      res.status(500).json({ error: "Failed to fetch wallet" });
    }
  });

  app.post("/api/wallet/load", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { amount } = req.body;

      if (!amount || parseFloat(amount) <= 0) {
        return res.status(400).json({ error: "Invalid amount" });
      }

      const transaction = await storage.loadMoney(userId, amount);
      const wallet = await storage.getOrCreateWallet(userId);

      res.json({ transaction, wallet });
    } catch (error) {
      console.error("Error loading money:", error);
      res.status(500).json({ error: "Failed to load money" });
    }
  });

  app.get("/api/wallet/transactions", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 10;
      const transactions = await storage.getTransactionHistory(userId, limit);

      res.json(transactions);
    } catch (error) {
      console.error("Error fetching transactions:", error);
      res.status(500).json({ error: "Failed to fetch transactions" });
    }
  });

  app.get("/api/wallet/blockchain", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const transactions = await storage.getAllTransactions();
      res.json(transactions);
    } catch (error) {
      console.error("Error fetching blockchain:", error);
      res.status(500).json({ error: "Failed to fetch blockchain" });
    }
  });

  app.post("/api/wallet/withdraw", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { amount, withdrawalMethod, accountDetails } = req.body;

      if (!amount || parseFloat(amount) <= 0) {
        return res.status(400).json({ error: "Invalid amount" });
      }

      if (!withdrawalMethod) {
        return res.status(400).json({ error: "Withdrawal method is required" });
      }

      const withdrawal = await storage.createWithdrawal(userId, amount, withdrawalMethod, accountDetails);
      const wallet = await storage.getOrCreateWallet(userId);

      res.json({ withdrawal, wallet });
    } catch (error: any) {
      console.error("Error creating withdrawal:", error);
      res.status(500).json({ error: error.message || "Failed to create withdrawal" });
    }
  });

  app.get("/api/wallet/withdrawals", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const limit = req.query.limit ? parseInt(req.query.limit as string) : 10;
      const withdrawals = await storage.getWithdrawalHistory(userId, limit);

      res.json(withdrawals);
    } catch (error) {
      console.error("Error fetching withdrawals:", error);
      res.status(500).json({ error: "Failed to fetch withdrawals" });
    }
  });

  // NFT Profile Picture Marketplace routes
  app.get("/api/nfts", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      const nfts = await storage.getAllNftProfilePictures(userId || undefined);
      res.json(nfts);
    } catch (error) {
      console.error("Error fetching NFTs:", error);
      res.status(500).json({ error: "Failed to fetch NFTs" });
    }
  });

  app.get("/api/nfts/owned", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const nfts = await storage.getUserOwnedNfts(userId);
      res.json(nfts);
    } catch (error) {
      console.error("Error fetching owned NFTs:", error);
      res.status(500).json({ error: "Failed to fetch owned NFTs" });
    }
  });

  app.get("/api/nfts/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const nft = await storage.getNftProfilePicture(id);
      
      if (!nft) {
        return res.status(404).json({ error: "NFT not found" });
      }

      res.json(nft);
    } catch (error) {
      console.error("Error fetching NFT:", error);
      res.status(500).json({ error: "Failed to fetch NFT" });
    }
  });

  app.post("/api/nfts/purchase", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { nftId } = req.body;
      if (!nftId) {
        return res.status(400).json({ error: "NFT ID required" });
      }

      const nft = await storage.getNftProfilePicture(nftId);
      if (!nft) {
        return res.status(404).json({ error: "NFT not found" });
      }

      // Check if already owned
      const alreadyOwned = await storage.doesUserOwnNft(userId, nftId);
      if (alreadyOwned) {
        return res.status(400).json({ error: "You already own this NFT" });
      }

      // Check if sold out
      if (nft.totalSupply > 0 && nft.mintedCount >= nft.totalSupply) {
        return res.status(400).json({ error: "This NFT is sold out" });
      }

      // Purchase NFT
      const ownership = await storage.purchaseNft(userId, nftId);
      await storage.incrementNftMintedCount(nftId);

      res.json(ownership);
    } catch (error) {
      console.error("Error purchasing NFT:", error);
      res.status(500).json({ error: "Failed to purchase NFT" });
    }
  });

  app.post("/api/nfts/equip", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { nftId } = req.body;

      // If nftId is provided, verify ownership
      if (nftId) {
        const owns = await storage.doesUserOwnNft(userId, nftId);
        if (!owns) {
          return res.status(403).json({ error: "You don't own this NFT" });
        }
      }

      // Equip or unequip NFT
      await storage.equipNft(userId, nftId || null);

      res.json({ success: true });
    } catch (error) {
      console.error("Error equipping NFT:", error);
      res.status(500).json({ error: "Failed to equip NFT" });
    }
  });

  app.post("/api/nfts/resale", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { nftId, price } = req.body;
      if (!nftId || price === undefined) {
        return res.status(400).json({ error: "NFT ID and price required" });
      }

      const priceInCents = Math.round(price * 100);
      if (priceInCents <= 0) {
        return res.status(400).json({ error: "Price must be greater than 0" });
      }

      await storage.listNftForResale(userId, nftId, priceInCents);

      res.json({ success: true });
    } catch (error: any) {
      console.error("Error listing NFT for resale:", error);
      res.status(500).json({ error: error.message || "Failed to list NFT for resale" });
    }
  });

  // Trust Badge routes
  app.get("/api/trust-badge/:userId", async (req, res) => {
    try {
      const { userId } = req.params;
      const badge = await storage.getUserTrustBadge(userId);
      
      if (!badge) {
        return res.status(404).json({ error: "No trust badge found" });
      }

      res.json(badge);
    } catch (error) {
      console.error("Error fetching trust badge:", error);
      res.status(500).json({ error: "Failed to fetch trust badge" });
    }
  });

  app.post("/api/trust-badge/purchase", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { type } = req.body;
      if (!type) {
        return res.status(400).json({ error: "Badge type required" });
      }

      // Check if user already has a badge
      const existingBadge = await storage.getUserTrustBadge(userId);
      if (existingBadge) {
        return res.status(400).json({ error: "You already have a trust badge" });
      }

      // TODO: Integrate with Stripe for $10 payment
      // For now, just create the badge
      const badge = await storage.purchaseTrustBadge(userId, type);

      res.json(badge);
    } catch (error) {
      console.error("Error purchasing trust badge:", error);
      res.status(500).json({ error: "Failed to purchase trust badge" });
    }
  });

  app.post("/api/ratings", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { targetUserId, deliveryRating, honestyRating, professionalismRating, comment } = req.body;

      if (!targetUserId || !deliveryRating || !honestyRating || !professionalismRating) {
        return res.status(400).json({ error: "All ratings are required" });
      }

      // Check if target user has a trust badge
      const badge = await storage.getUserTrustBadge(targetUserId);
      if (!badge) {
        return res.status(400).json({ error: "This user doesn't have a trust badge" });
      }

      // Check if user has already rated this person
      const hasRated = await storage.hasUserRated(targetUserId, userId);
      if (hasRated) {
        return res.status(400).json({ error: "You have already rated this user" });
      }

      // Create rating
      const rating = await storage.createUserRating({
        targetUserId,
        raterUserId: userId,
        deliveryRating,
        honestyRating,
        professionalismRating,
        comment: comment || null,
      });

      res.json(rating);
    } catch (error) {
      console.error("Error creating rating:", error);
      res.status(500).json({ error: "Failed to create rating" });
    }
  });

  app.get("/api/ratings/:userId", async (req, res) => {
    try {
      const { userId } = req.params;
      const ratings = await storage.getUserRatings(userId);
      res.json(ratings);
    } catch (error) {
      console.error("Error fetching ratings:", error);
      res.status(500).json({ error: "Failed to fetch ratings" });
    }
  });

  app.get("/api/promoter-stats/:userId", async (req, res) => {
    try {
      const { userId } = req.params;
      const stats = await storage.getPromoterStats(userId);
      
      if (!stats) {
        return res.status(404).json({ error: "No promoter stats found" });
      }

      res.json(stats);
    } catch (error) {
      console.error("Error fetching promoter stats:", error);
      res.status(500).json({ error: "Failed to fetch promoter stats" });
    }
  });

  // Group routes
  app.post("/api/groups", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { name, description, memberIds, avatarColor, isChannelMode, joinFee } = req.body;
      
      if (!name || !memberIds || !Array.isArray(memberIds)) {
        return res.status(400).json({ error: "Invalid group data" });
      }

      const group = await storage.createGroup({
        name,
        description: description || null,
        creatorId: currentUserId,
        avatarColor: avatarColor || "220 90% 56%",
        isChannelMode: isChannelMode || false,
        joinFee: joinFee || "0.00",
      });

      await storage.addGroupMember({
        groupId: group.id,
        userId: currentUserId,
        isAdmin: true,
      });

      for (const memberId of memberIds) {
        if (memberId !== currentUserId) {
          await storage.addGroupMember({
            groupId: group.id,
            userId: memberId,
            isAdmin: false,
          });
        }
      }

      const conversation = await storage.createConversation({
        user1Id: null,
        user2Id: null,
        isGroup: true,
        groupId: group.id,
      });

      res.json({ group, conversationId: conversation.id });
    } catch (error) {
      console.error("Error creating group:", error);
      res.status(500).json({ error: "Failed to create group" });
    }
  });

  app.get("/api/groups/:groupId", async (req, res) => {
    try {
      const { groupId } = req.params;
      const group = await storage.getGroup(groupId);
      
      if (!group) {
        return res.status(404).json({ error: "Group not found" });
      }

      res.json(group);
    } catch (error) {
      console.error("Error fetching group:", error);
      res.status(500).json({ error: "Failed to fetch group" });
    }
  });

  app.get("/api/groups", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const groups = await storage.getUserGroups(userId);
      res.json(groups);
    } catch (error) {
      console.error("Error fetching groups:", error);
      res.status(500).json({ error: "Failed to fetch groups" });
    }
  });

  // Join a group (with payment if required)
  app.post("/api/groups/:groupId/join", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { groupId } = req.params;

      // Get group details
      const group = await storage.getGroup(groupId);
      if (!group) {
        return res.status(404).json({ error: "Group not found" });
      }

      // Check if user is already a member
      const isAlreadyMember = await storage.isGroupMember(groupId, currentUserId);
      if (isAlreadyMember) {
        return res.status(400).json({ error: "Already a member of this group" });
      }

      // Check if there's a join fee
      const joinFee = parseFloat(group.joinFee as string);
      if (joinFee > 0) {
        // Verify user has enough balance
        const userBalance = parseFloat(await storage.getWalletBalance(currentUserId));
        if (userBalance < joinFee) {
          return res.status(400).json({ 
            error: "Insufficient QP balance",
            required: joinFee,
            current: userBalance
          });
        }

        // Transfer QP from user to group creator
        await storage.sendMoney(currentUserId, group.creatorId, joinFee.toFixed(2));
      }

      // Add user to group
      const member = await storage.addGroupMember({
        groupId,
        userId: currentUserId,
        isAdmin: false,
      });

      res.json({ 
        success: true, 
        member,
        paidAmount: joinFee 
      });
    } catch (error) {
      console.error("Error joining group:", error);
      res.status(500).json({ error: "Failed to join group" });
    }
  });

  app.post("/api/groups/:groupId/members", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { groupId } = req.params;
      const { userId } = req.body;

      if (!userId) {
        return res.status(400).json({ error: "User ID required" });
      }

      const member = await storage.addGroupMember({
        groupId,
        userId,
        isAdmin: false,
      });

      res.json(member);
    } catch (error) {
      console.error("Error adding group member:", error);
      res.status(500).json({ error: "Failed to add group member" });
    }
  });

  app.delete("/api/groups/:groupId/members/:userId", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { groupId, userId } = req.params;

      await storage.removeGroupMember(groupId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error removing group member:", error);
      res.status(500).json({ error: "Failed to remove group member" });
    }
  });

  // Get group members with their roles and status
  app.get("/api/groups/:groupId/members", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { groupId } = req.params;

      // Get all group members
      const members = await db.select({
        id: users.id,
        displayName: users.displayName,
        email: users.email,
        avatarColor: users.avatarColor,
        equippedNftId: users.equippedNftId,
        isOnline: users.isOnline,
        isAdmin: groupMembers.isAdmin,
        isMuted: groupMembers.isMuted,
        isBanned: groupMembers.isBanned,
      })
      .from(groupMembers)
      .innerJoin(users, eq(users.id, groupMembers.userId))
      .where(eq(groupMembers.groupId, groupId));

      // Get NFT image URLs for members with equipped NFTs
      const membersWithNfts = await Promise.all(
        members.map(async (member) => {
          if (member.equippedNftId) {
            const nft = await storage.getNftProfilePicture(member.equippedNftId);
            return {
              ...member,
              nftImageUrl: nft?.imageUrl,
              memberData: {
                isAdmin: member.isAdmin,
                isMuted: member.isMuted,
                isBanned: member.isBanned,
              }
            };
          }
          return {
            ...member,
            nftImageUrl: null,
            memberData: {
              isAdmin: member.isAdmin,
              isMuted: member.isMuted,
              isBanned: member.isBanned,
            }
          };
        })
      );

      res.json(membersWithNfts);
    } catch (error) {
      console.error("Error fetching group members:", error);
      res.status(500).json({ error: "Failed to fetch group members" });
    }
  });

  // Group admin actions
  // Group encryption key exchange
  // GET /api/groups/:groupId/key — retrieve caller's encrypted group key
  app.get("/api/groups/:groupId/key", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) return res.status(401).json({ error: "Unauthorized" });

      const { groupId } = req.params;
      const isMember = await storage.isGroupMember(groupId, currentUserId);
      if (!isMember) return res.status(403).json({ error: "Not a group member" });

      const key = await storage.getGroupKey(groupId, currentUserId);
      res.json({ encryptedKey: key?.encryptedKey || null });
    } catch (error) {
      console.error("Error getting group key:", error);
      res.status(500).json({ error: "Failed to get group key" });
    }
  });

  // POST /api/groups/:groupId/keys — store encrypted keys for group members (admin or creator)
  // Body: { keys: [{ userId, encryptedKey }] }
  app.post("/api/groups/:groupId/keys", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) return res.status(401).json({ error: "Unauthorized" });

      const { groupId } = req.params;
      const isAdmin = await storage.isGroupAdmin(groupId, currentUserId);
      if (!isAdmin) return res.status(403).json({ error: "Only admins can distribute group keys" });

      const { keys } = req.body;
      if (!Array.isArray(keys) || keys.length === 0) {
        return res.status(400).json({ error: "keys must be a non-empty array" });
      }

      await Promise.all(keys.map(({ userId, encryptedKey }: { userId: string; encryptedKey: string }) =>
        storage.setGroupKey(groupId, userId, encryptedKey)
      ));

      res.json({ success: true, count: keys.length });
    } catch (error) {
      console.error("Error setting group keys:", error);
      res.status(500).json({ error: "Failed to set group keys" });
    }
  });

  // GET /api/groups/:groupId/members-public-keys — returns all members' public keys for key distribution
  app.get("/api/groups/:groupId/members-public-keys", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) return res.status(401).json({ error: "Unauthorized" });

      const { groupId } = req.params;
      const isMember = await storage.isGroupMember(groupId, currentUserId);
      if (!isMember) return res.status(403).json({ error: "Not a group member" });

      const members = await storage.getGroupMembers(groupId);
      const publicKeys = members
        .filter(m => m.publicKey)
        .map(m => ({ userId: m.id, displayName: m.displayName, publicKey: m.publicKey }));

      res.json(publicKeys);
    } catch (error) {
      console.error("Error fetching member public keys:", error);
      res.status(500).json({ error: "Failed to fetch member public keys" });
    }
  });

  app.post("/api/groups/:groupId/admin/ban", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { groupId } = req.params;
      const { userId } = req.body;

      // Check if current user is admin
      const isAdmin = await storage.isGroupAdmin(groupId, currentUserId);
      if (!isAdmin) {
        return res.status(403).json({ error: "Only admins can ban members" });
      }

      await storage.banGroupMember(groupId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error banning group member:", error);
      res.status(500).json({ error: "Failed to ban member" });
    }
  });

  app.post("/api/groups/:groupId/admin/mute", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { groupId } = req.params;
      const { userId, isMuted } = req.body;

      // Check if current user is admin
      const isAdmin = await storage.isGroupAdmin(groupId, currentUserId);
      if (!isAdmin) {
        return res.status(403).json({ error: "Only admins can mute members" });
      }

      await storage.muteGroupMember(groupId, userId, isMuted);
      res.json({ success: true });
    } catch (error) {
      console.error("Error muting group member:", error);
      res.status(500).json({ error: "Failed to mute member" });
    }
  });

  app.post("/api/groups/:groupId/admin/assign", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { groupId } = req.params;
      const { userId, isAdmin } = req.body;

      // Check if current user is admin
      const isCurrentUserAdmin = await storage.isGroupAdmin(groupId, currentUserId);
      if (!isCurrentUserAdmin) {
        return res.status(403).json({ error: "Only admins can assign admin privileges" });
      }

      await storage.setGroupAdmin(groupId, userId, isAdmin);
      res.json({ success: true });
    } catch (error) {
      console.error("Error setting group admin:", error);
      res.status(500).json({ error: "Failed to set admin status" });
    }
  });

  app.post("/api/groups/:groupId/admin/kick", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const currentUserId = await resolveUserId(headerUserId);
      if (!currentUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { groupId } = req.params;
      const { userId } = req.body;

      // Check if current user is admin
      const isAdmin = await storage.isGroupAdmin(groupId, currentUserId);
      if (!isAdmin) {
        return res.status(403).json({ error: "Only admins can kick members" });
      }

      await storage.removeGroupMember(groupId, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error kicking group member:", error);
      res.status(500).json({ error: "Failed to kick member" });
    }
  });

  // Admin: Get all moderation reports
  app.get("/api/admin/reports", async (_req, res) => {
    try {
      const reports = await storage.getAllUserReports();
      res.json(reports);
    } catch (error) {
      console.error("Error fetching reports:", error);
      res.status(500).json({ error: "Failed to fetch reports" });
    }
  });

  // Admin: Take moderation action on a report (dismiss, warn, ban)
  app.post("/api/admin/reports/:reportId/action", async (req, res) => {
    try {
      const { reportId } = req.params;
      const { action, reportedUserId } = req.body;

      if (!["dismiss", "warn", "ban"].includes(action)) {
        return res.status(400).json({ error: "Invalid action" });
      }

      if (action === "dismiss") {
        await storage.updateUserReportStatus(reportId, "dismissed");
      } else if (action === "warn") {
        if (!reportedUserId) {
          return res.status(400).json({ error: "reportedUserId is required for warn action" });
        }
        await storage.updateUserReportStatus(reportId, "resolved");
        wsService.sendToUser(reportedUserId, {
          type: "moderation_warning",
          message: "You have received a warning for violating our community guidelines. Further violations may result in a permanent ban.",
        });
      } else if (action === "ban") {
        if (!reportedUserId) {
          return res.status(400).json({ error: "reportedUserId is required for ban action" });
        }
        await storage.banUser(reportedUserId);
        await storage.updateUserReportStatus(reportId, "resolved");
        wsService.sendToUser(reportedUserId, {
          type: "moderation_banned",
          message: "Your account has been suspended for violating our community guidelines.",
        });
      }

      res.json({ success: true });
    } catch (error) {
      console.error("Error taking moderation action:", error);
      res.status(500).json({ error: "Failed to take moderation action" });
    }
  });

  // Admin: Get database status
  app.get("/api/admin/db-status", async (_req, res) => {
    try {
      const testUsers = await storage.getAllUsers();
      const authenticatedUsers = testUsers.filter(u => !u.isAnonymous);
      const friendRequests = await storage.getAllFriendRequests();
      
      const testEmails = ["alice@test.com", "bob@test.com", "charlie@test.com", "diana@test.com", "evan@test.com"];
      
      res.json({
        totalUsers: testUsers.length,
        authenticatedUsers: authenticatedUsers.map(u => ({
          displayName: u.displayName,
          email: u.email,
          isAnonymous: u.isAnonymous,
          isTestUser: u.email ? testEmails.includes(u.email) : false,
          password: u.email && testEmails.includes(u.email) ? "password123" : null,
        })),
        friendRequests: friendRequests.map((fr: FriendRequest) => ({
          id: fr.id,
          senderId: fr.senderId,
          receiverId: fr.receiverId,
          status: fr.status,
        })),
      });
    } catch (error) {
      console.error("Error getting DB status:", error);
      res.status(500).json({ error: String(error) });
    }
  });

  // Admin: Manual seed database
  app.post("/api/admin/seed", async (_req, res) => {
    try {
      const logs: string[] = [];
      
      logs.push("🌱 Starting manual database seed...");
      
      // Create test users
      const password = await bcrypt.hash("password123", 10);
      const testUserData = [
        { email: "alice@test.com", displayName: "alice", avatarColor: "220 90% 56%" },
        { email: "bob@test.com", displayName: "bob", avatarColor: "168 76% 42%" },
        { email: "charlie@test.com", displayName: "charlie", avatarColor: "280 65% 60%" },
        { email: "diana@test.com", displayName: "diana", avatarColor: "350 80% 55%" },
        { email: "evan@test.com", displayName: "evan", avatarColor: "120 70% 50%" },
      ];

      let createdCount = 0;
      for (const userData of testUserData) {
        try {
          const existing = await storage.getUserByEmail(userData.email);
          if (!existing) {
            await storage.createAuthUser(userData.email, userData.displayName, password, userData.avatarColor);
            logs.push(`✅ Created user: ${userData.displayName}`);
            createdCount++;
          } else {
            logs.push(`✓ User already exists: ${userData.displayName}`);
          }
        } catch (error) {
          logs.push(`❌ Error creating ${userData.displayName}: ${error}`);
        }
      }

      // Create friend relationships
      const testUsers = await storage.getAllUsers();
      const userMap: Record<string, string> = {};
      testUsers.forEach(u => {
        if (u.email && u.email.includes('@test.com')) {
          userMap[u.displayName] = u.id;
        }
      });

      const relationships = [
        { sender: "alice", receiver: "bob" },
        { sender: "alice", receiver: "charlie" },
        { sender: "alice", receiver: "diana" },
        { sender: "bob", receiver: "charlie" },
        { sender: "bob", receiver: "evan" },
        { sender: "charlie", receiver: "diana" },
        { sender: "diana", receiver: "evan" },
      ];

      let relationshipCount = 0;
      for (const rel of relationships) {
        if (!userMap[rel.sender] || !userMap[rel.receiver]) {
          logs.push(`⚠️  Skipping ${rel.sender} → ${rel.receiver}: user not found`);
          continue;
        }

        try {
          const existing = await storage.getFriendRequest(userMap[rel.sender], userMap[rel.receiver]);
          if (!existing) {
            await storage.createFriendRequest({
              senderId: userMap[rel.sender],
              receiverId: userMap[rel.receiver],
            });
            await storage.updateFriendRequestStatus(
              (await storage.getFriendRequest(userMap[rel.sender], userMap[rel.receiver]))!.id,
              "accepted"
            );
            logs.push(`✅ Created friendship: ${rel.sender} ↔ ${rel.receiver}`);
            relationshipCount++;
          } else {
            logs.push(`✓ Friendship already exists: ${rel.sender} ↔ ${rel.receiver}`);
          }
        } catch (error) {
          logs.push(`❌ Error creating friendship ${rel.sender} → ${rel.receiver}: ${error}`);
        }
      }

      // Create some pending friend requests
      const pendingRequests = [
        { sender: "evan", receiver: "alice" },  // evan wants to be friends with alice
        { sender: "charlie", receiver: "evan" }, // charlie wants to be friends with evan
      ];

      let pendingCount = 0;
      for (const req of pendingRequests) {
        if (!userMap[req.sender] || !userMap[req.receiver]) {
          logs.push(`⚠️  Skipping pending request ${req.sender} → ${req.receiver}: user not found`);
          continue;
        }

        try {
          const existing = await storage.getFriendRequest(userMap[req.sender], userMap[req.receiver]);
          if (!existing) {
            await storage.createFriendRequest({
              senderId: userMap[req.sender],
              receiverId: userMap[req.receiver],
            });
            logs.push(`✅ Created pending request: ${req.sender} → ${req.receiver}`);
            pendingCount++;
          } else {
            logs.push(`✓ Pending request already exists: ${req.sender} → ${req.receiver}`);
          }
        } catch (error) {
          logs.push(`❌ Error creating pending request ${req.sender} → ${req.receiver}: ${error}`);
        }
      }

      // Create all NFT profile pictures (free and paid)
      const allNfts = [
        // Free NFTs
        {
          name: "Stellar Bot",
          description: "A friendly robot from the stars",
          imageUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=stellarbot",
          rarity: "common",
          price: 0,
          totalSupply: 0,
        },
        {
          name: "Pixel Pal",
          description: "Your trusty digital companion",
          imageUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=pixelpal",
          rarity: "common",
          price: 0,
          totalSupply: 0,
        },
        {
          name: "Neon Spark",
          description: "Electric personality in a bot",
          imageUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=neonspark",
          rarity: "rare",
          price: 0,
          totalSupply: 0,
        },
        {
          name: "Azure Circuit",
          description: "Calm logic meets cool design",
          imageUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=azurecircuit",
          rarity: "common",
          price: 0,
          totalSupply: 0,
        },
        {
          name: "Golden Gear",
          description: "Premium mechanics for your profile",
          imageUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=goldengear",
          rarity: "epic",
          price: 0,
          totalSupply: 0,
        },
        // Paid NFTs
        {
          name: "Quantum Nexus",
          description: "Limited edition quantum-themed avatar",
          imageUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=quantumnexus",
          rarity: "rare",
          price: 500, // $5.00
          totalSupply: 100,
        },
        {
          name: "Cyber Phoenix",
          description: "Rare cyberpunk phoenix rising",
          imageUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=cyberphoenix",
          rarity: "epic",
          price: 1000, // $10.00
          totalSupply: 50,
        },
        {
          name: "Diamond Core",
          description: "Ultra-rare crystalline masterpiece",
          imageUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=diamondcore",
          rarity: "legendary",
          price: 2500, // $25.00
          totalSupply: 10,
        },
        {
          name: "Shadow Ninja",
          description: "Stealth mode activated",
          imageUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=shadowninja",
          rarity: "epic",
          price: 750, // $7.50
          totalSupply: 75,
        },
        {
          name: "Cosmic Dragon",
          description: "Mythical space dragon",
          imageUrl: "https://api.dicebear.com/7.x/bottts/svg?seed=cosmicdragon",
          rarity: "legendary",
          price: 5000, // $50.00
          totalSupply: 5,
        },
      ];

      let nftCount = 0;
      for (const nftData of allNfts) {
        try {
          const existingNfts = await storage.getAllNftProfilePictures();
          const exists = existingNfts.some(nft => nft.name === nftData.name);
          
          if (!exists) {
            await storage.createNftProfilePicture(nftData);
            const type = nftData.price === 0 ? "free" : "paid";
            logs.push(`✅ Created ${type} NFT: ${nftData.name} (${nftData.rarity})`);
            nftCount++;
          } else {
            logs.push(`✓ NFT already exists: ${nftData.name}`);
          }
        } catch (error) {
          logs.push(`❌ Error creating NFT ${nftData.name}: ${error}`);
        }
      }

      // Create advertising topics
      const adTopicData = [
        { name: "Technology", description: "Tech products, gadgets, software", keywords: ["computer", "laptop", "phone", "software", "app", "tech", "gadget", "device", "AI", "coding", "programming"] },
        { name: "Finance", description: "Banking, investing, cryptocurrency", keywords: ["money", "invest", "stock", "crypto", "bitcoin", "bank", "loan", "credit", "trading", "finance", "wallet"] },
        { name: "Gaming", description: "Video games, esports, gaming gear", keywords: ["game", "gaming", "xbox", "playstation", "nintendo", "steam", "esports", "twitch", "streaming"] },
        { name: "Fashion", description: "Clothing, accessories, style", keywords: ["fashion", "clothes", "shoes", "style", "outfit", "dress", "wear", "brand", "shopping"] },
        { name: "Health", description: "Fitness, wellness, healthcare", keywords: ["health", "fitness", "gym", "workout", "diet", "nutrition", "wellness", "medical", "doctor"] },
        { name: "Travel", description: "Vacations, flights, hotels", keywords: ["travel", "trip", "vacation", "flight", "hotel", "booking", "destination", "tourist", "airline"] },
        { name: "Food", description: "Restaurants, cooking, delivery", keywords: ["food", "restaurant", "cooking", "recipe", "delivery", "order", "eat", "hungry", "meal"] },
        { name: "Education", description: "Courses, learning, skills", keywords: ["learn", "course", "class", "study", "education", "school", "university", "degree", "skill"] },
        { name: "Entertainment", description: "Movies, music, streaming", keywords: ["movie", "music", "netflix", "spotify", "concert", "show", "entertainment", "stream", "watch"] },
        { name: "Real Estate", description: "Homes, apartments, property", keywords: ["house", "apartment", "rent", "buy", "property", "real estate", "home", "mortgage", "living"] },
        { name: "Automotive", description: "Cars, motorcycles, vehicles", keywords: ["car", "vehicle", "drive", "motorcycle", "auto", "tesla", "electric", "dealer"] },
        { name: "Beauty", description: "Skincare, makeup, cosmetics", keywords: ["beauty", "skincare", "makeup", "cosmetic", "hair", "salon", "spa", "treatment"] },
      ];

      let topicCount = 0;
      for (const topicData of adTopicData) {
        try {
          const existingTopics = await storage.getActiveAdTopics();
          const exists = existingTopics.some(t => t.name === topicData.name);
          if (!exists) {
            await db.insert(adTopics).values(topicData);
            logs.push(`✅ Created ad topic: ${topicData.name}`);
            topicCount++;
          } else {
            logs.push(`✓ Ad topic already exists: ${topicData.name}`);
          }
        } catch (error) {
          logs.push(`❌ Error creating ad topic ${topicData.name}: ${error}`);
        }
      }

      logs.push(`\n📊 Summary: Created ${createdCount} users, ${relationshipCount} friendships, ${pendingCount} pending requests, ${nftCount} NFTs, and ${topicCount} ad topics`);
      
      res.json({ success: true, logs });
    } catch (error) {
      console.error("Seed error:", error);
      res.status(500).json({ success: false, error: String(error) });
    }
  });

  // Admin: Reset database (delete all test users)
  app.post("/api/admin/reset", async (_req, res) => {
    try {
      const logs: string[] = [];
      
      logs.push("🗑️  Starting database reset...");
      
      // Get all test users
      const testUsers = await storage.getAllUsers();
      const testUserEmails = ["alice@test.com", "bob@test.com", "charlie@test.com", "diana@test.com", "evan@test.com"];
      
      let deletedCount = 0;
      for (const user of testUsers) {
        if (user.email && testUserEmails.includes(user.email)) {
          try {
            await storage.deleteUser(user.id);
            logs.push(`🗑️  Deleted user: ${user.displayName}`);
            deletedCount++;
          } catch (error) {
            logs.push(`❌ Error deleting ${user.displayName}: ${error}`);
          }
        }
      }

      logs.push(`\n📊 Summary: Deleted ${deletedCount} test users and their relationships`);
      logs.push("✅ Database is now clean - ready for seeding");
      
      res.json({ success: true, logs });
    } catch (error) {
      console.error("Reset error:", error);
      res.status(500).json({ success: false, error: String(error) });
    }
  });

  // Stories API endpoints
  app.post("/api/stories", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      // Check story count for today
      const storyCountToday = await storage.getUserStoryCountToday(userId);
      const isVip = user.isVip;
      
      // Free users: 3 stories per day, VIP: unlimited
      if (!isVip && storyCountToday >= 3) {
        return res.status(403).json({ 
          error: "Daily story limit reached", 
          message: "Free users can post 3 stories per day. Upgrade to VIP for 5+ stories." 
        });
      }

      // Validate only the fields from request body (omit userId and expiresAt)
      const validatedData = insertStorySchema.omit({ userId: true, expiresAt: true }).parse(req.body);
      
      // Set expiry to 24 hours from now
      const expiresAt = new Date();
      expiresAt.setHours(expiresAt.getHours() + 24);

      const story = await storage.createStory({
        ...validatedData,
        userId,
        expiresAt,
      });

      res.json(story);
    } catch (error) {
      console.error("Error creating story:", error);
      res.status(500).json({ error: "Failed to create story" });
    }
  });

  app.get("/api/stories", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const stories = await storage.getAllActiveStories(userId);
      const filtered = await Promise.all(stories.map(async (story) => {
        const filteredUser = await applyLastSeenVisibility(story.user, userId);
        return { ...story, user: filteredUser };
      }));
      res.json(filtered);
    } catch (error) {
      console.error("Error fetching stories:", error);
      res.status(500).json({ error: "Failed to fetch stories" });
    }
  });

  app.get("/api/stories/user/:userId", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const requesterId = await resolveUserId(headerUserId);
      const { userId: targetUserId } = req.params;
      const stories = await storage.getUserActiveStories(targetUserId);
      const filtered = await Promise.all(stories.map(async (story) => {
        const filteredUser = await applyLastSeenVisibility(story.user, requesterId);
        return { ...story, user: filteredUser };
      }));
      res.json(filtered);
    } catch (error) {
      console.error("Error fetching user stories:", error);
      res.status(500).json({ error: "Failed to fetch user stories" });
    }
  });

  app.get("/api/stories/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const story = await storage.getStory(id);
      
      if (!story) {
        return res.status(404).json({ error: "Story not found" });
      }

      res.json(story);
    } catch (error) {
      console.error("Error fetching story:", error);
      res.status(500).json({ error: "Failed to fetch story" });
    }
  });

  app.post("/api/stories/:id/view", async (req, res) => {
    try {
      const { id } = req.params;
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      await storage.markStoryAsViewed(id, userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error marking story as viewed:", error);
      res.status(500).json({ error: "Failed to mark story as viewed" });
    }
  });

  // Livestream API endpoints
  app.post("/api/groups/:groupId/livestream/start", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const streamerId = await resolveUserId(headerUserId);
      
      if (!streamerId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { groupId } = req.params;

      // Check if user is a group member
      const isMember = await storage.isGroupMember(groupId, streamerId);
      if (!isMember) {
        return res.status(403).json({ error: "Not a group member" });
      }

      // Check if there's already an active livestream
      const existingStream = await storage.getActiveLivestream(groupId);
      if (existingStream) {
        return res.status(409).json({ error: "A livestream is already active in this group" });
      }

      const livestream = await storage.createLivestream({ groupId, streamerId });
      res.json(livestream);
    } catch (error) {
      console.error("Error starting livestream:", error);
      res.status(500).json({ error: "Failed to start livestream" });
    }
  });

  app.post("/api/livestreams/:id/end", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { id } = req.params;

      await storage.endLivestream(id);
      res.json({ success: true });
    } catch (error) {
      console.error("Error ending livestream:", error);
      res.status(500).json({ error: "Failed to end livestream" });
    }
  });

  app.get("/api/groups/:groupId/livestream", async (req, res) => {
    try {
      const { groupId } = req.params;
      const livestream = await storage.getActiveLivestream(groupId);
      res.json(livestream || null);
    } catch (error) {
      console.error("Error fetching livestream:", error);
      res.status(500).json({ error: "Failed to fetch livestream" });
    }
  });

  // Error Reporting Routes
  app.post("/api/error-reports", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      const validatedData = insertErrorReportSchema.parse(req.body);
      
      const errorReport = await storage.createErrorReport({
        ...validatedData,
        userId: userId || undefined,
      });

      res.json(errorReport);
    } catch (error) {
      console.error("Error creating error report:", error);
      res.status(500).json({ error: "Failed to create error report" });
    }
  });

  app.get("/api/error-reports", async (req, res) => {
    try {
      const reports = await storage.getAllErrorReports();
      res.json(reports);
    } catch (error) {
      console.error("Error fetching error reports:", error);
      res.status(500).json({ error: "Failed to fetch error reports" });
    }
  });

  app.get("/api/error-reports/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const report = await storage.getErrorReport(id);
      
      if (!report) {
        return res.status(404).json({ error: "Error report not found" });
      }

      res.json(report);
    } catch (error) {
      console.error("Error fetching error report:", error);
      res.status(500).json({ error: "Failed to fetch error report" });
    }
  });

  app.patch("/api/error-reports/:id/status", async (req, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;

      if (!status || !["open", "fixed"].includes(status)) {
        return res.status(400).json({ error: "Invalid status. Must be 'open' or 'fixed'" });
      }

      const updatedReport = await storage.updateErrorReportStatus(id, status);

      if (!updatedReport) {
        return res.status(404).json({ error: "Error report not found" });
      }

      res.json(updatedReport);
    } catch (error) {
      console.error("Error updating error report status:", error);
      res.status(500).json({ error: "Failed to update error report status" });
    }
  });

  // Store production URL for auto-sync
  const PRODUCTION_URL = "https://talkonce.replit.app";

  // Auto-sync from production every 2 minutes (only in dev mode)
  if (process.env.NODE_ENV === 'development') {
    setInterval(async () => {
      try {
        const response = await fetch(`${PRODUCTION_URL}/api/error-reports/export/debug2024`);
        if (response.ok) {
          const data = await response.json();
          if (data.reports && data.reports.length > 0) {
            let imported = 0;
            const existingReports = await storage.getAllErrorReports();
            
            for (const report of data.reports) {
              const exists = existingReports.some(r => 
                r.debugLogs?.includes(`[PROD-ID:${report.id}]`)
              );
              
              if (!exists) {
                await storage.createErrorReport({
                  consoleErrors: report.consoleErrors,
                  debugLogs: `[PROD-ID:${report.id}] [Synced from Production]\n\n${report.debugLogs}`,
                  url: report.url,
                  userAgent: report.userAgent,
                  browserName: report.browserName,
                  browserVersion: report.browserVersion,
                  deviceType: report.deviceType,
                  userId: report.userId,
                });
                imported++;
              }
            }
            
            if (imported > 0) {
              console.log(`[Auto-Sync] Imported ${imported} new bug reports from production`);
            }
          }
        }
      } catch (error) {
        // Silent fail for auto-sync
      }
    }, 2 * 60 * 1000); // Every 2 minutes
    
    console.log(`[Auto-Sync] Enabled - syncing bug reports from ${PRODUCTION_URL} every 2 minutes`);
  }

  // Public endpoint to export error reports (for syncing to dev)
  // Uses a simple token for basic auth - not sensitive data, just debug logs
  app.get("/api/error-reports/export/:token", async (req, res) => {
    try {
      const { token } = req.params;
      // Simple token check - use "debug2024" as the export token
      if (token !== "debug2024") {
        return res.status(401).json({ error: "Invalid token" });
      }

      const reports = await storage.getAllErrorReports();
      
      // Add CORS headers for cross-origin fetching
      res.header("Access-Control-Allow-Origin", "*");
      res.json({
        exportedAt: new Date().toISOString(),
        count: reports.length,
        reports: reports
      });
    } catch (error) {
      console.error("Error exporting error reports:", error);
      res.status(500).json({ error: "Failed to export error reports" });
    }
  });

  // Import error reports from production (for dev environment)
  app.post("/api/error-reports/import", async (req, res) => {
    try {
      const { reports } = req.body;
      
      if (!Array.isArray(reports)) {
        return res.status(400).json({ error: "Reports must be an array" });
      }

      let imported = 0;
      for (const report of reports) {
        try {
          // Check if report already exists (by original ID in metadata)
          const existingReports = await storage.getAllErrorReports();
          const exists = existingReports.some(r => 
            r.debugLogs?.includes(`[PROD-ID:${report.id}]`)
          );
          
          if (!exists) {
            await storage.createErrorReport({
              consoleErrors: report.consoleErrors,
              debugLogs: `[PROD-ID:${report.id}] [Synced from Production]\n\n${report.debugLogs}`,
              url: report.url,
              userAgent: report.userAgent,
              browserName: report.browserName,
              browserVersion: report.browserVersion,
              deviceType: report.deviceType,
              userId: report.userId,
            });
            imported++;
          }
        } catch (e) {
          console.error("Error importing single report:", e);
        }
      }

      res.json({ 
        success: true, 
        imported,
        skipped: reports.length - imported,
        message: `Imported ${imported} new reports, skipped ${reports.length - imported} duplicates`
      });
    } catch (error) {
      console.error("Error importing error reports:", error);
      res.status(500).json({ error: "Failed to import error reports" });
    }
  });

  // ========== ADVERTISING SYSTEM ROUTES ==========

  // Get all active ad topics
  app.get("/api/ad-topics", async (_req, res) => {
    try {
      const topics = await storage.getActiveAdTopics();
      res.json(topics);
    } catch (error) {
      console.error("Error fetching ad topics:", error);
      res.status(500).json({ error: "Failed to fetch ad topics" });
    }
  });

  // Increment user interest for a topic (called by client-side classifier)
  app.post("/api/user-interests/increment", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { topicId, increment = 1 } = req.body;
      
      if (!topicId) {
        return res.status(400).json({ error: "Topic ID required" });
      }

      await storage.incrementUserInterest(userId, topicId, increment);
      res.json({ success: true });
    } catch (error) {
      console.error("Error incrementing user interest:", error);
      res.status(500).json({ error: "Failed to update interest" });
    }
  });

  // Track user session (called when user comes online)
  app.post("/api/user-sessions/online", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      await storage.incrementUserSession(userId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error tracking user session:", error);
      res.status(500).json({ error: "Failed to track session" });
    }
  });

  // Get ad to serve for a user (based on their interests)
  app.get("/api/ads/serve", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      if (!userId) {
        return res.json(null); // No ad for unauthenticated users
      }

      // Check if user is ad-free
      const adPrefs = await storage.getUserAdPreferences(userId);
      if (adPrefs?.isAdFree) {
        const now = new Date();
        if (!adPrefs.adFreeUntil || new Date(adPrefs.adFreeUntil) > now) {
          return res.json(null);
        }
      }

      // Get user's top interests
      const interests = await storage.getUserInterests(userId);
      const sessionCount = await storage.getUserSessionCount(userId);
      
      if (interests.length === 0 || sessionCount === 0) {
        return res.json(null); // No interests tracked yet
      }

      // Find best matching campaign
      for (const interest of interests) {
        const interestScore = interest.interestCount / sessionCount;
        
        // Only serve ads if interest score is above threshold (0.1 = 10% of sessions mention topic)
        if (interestScore >= 0.1) {
          const campaign = await storage.getActiveCampaignForTopic(interest.topicId);
          if (campaign) {
            const topic = await storage.getAdTopic(interest.topicId);
            return res.json({ campaign, topic });
          }
        }
      }

      res.json(null);
    } catch (error) {
      console.error("Error serving ad:", error);
      res.status(500).json({ error: "Failed to serve ad" });
    }
  });

  // Track ad impression
  app.post("/api/ads/impression", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { campaignId, conversationId } = req.body;
      
      if (!campaignId) {
        return res.status(400).json({ error: "Campaign ID required" });
      }

      await storage.recordAdImpression(campaignId, userId, conversationId, "impression");
      res.json({ success: true });
    } catch (error) {
      console.error("Error recording impression:", error);
      res.status(500).json({ error: "Failed to record impression" });
    }
  });

  // Track ad click
  app.post("/api/ads/click", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { campaignId, conversationId } = req.body;
      
      if (!campaignId) {
        return res.status(400).json({ error: "Campaign ID required" });
      }

      await storage.recordAdImpression(campaignId, userId, conversationId, "click");
      res.json({ success: true });
    } catch (error) {
      console.error("Error recording click:", error);
      res.status(500).json({ error: "Failed to record click" });
    }
  });

  // ========== ADVERTISER PORTAL ROUTES ==========

  // Get advertiser account for the current logged-in TalkOnce user
  app.get("/api/advertisers/me", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const advertiser = await storage.getAdvertiserByUserId(userId);
      if (!advertiser) return res.status(404).json({ error: "No advertiser account" });
      res.json(advertiser);
    } catch (error) {
      console.error("Error fetching advertiser by user:", error);
      res.status(500).json({ error: "Failed to fetch advertiser" });
    }
  });

  // Register as advertiser (linked to current TalkOnce account)
  app.post("/api/advertisers", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      if (!headerUserId) return res.status(401).json({ error: "Unauthorized" });
      // Resolve to DB user if possible; fall back to header value for direct DB UUIDs
      const userId = (await resolveUserId(headerUserId)) ?? headerUserId;

      const { companyName, website } = req.body;
      if (!companyName) {
        return res.status(400).json({ error: "Company name required" });
      }

      // Check if user already has an advertiser account
      const existing = await storage.getAdvertiserByUserId(userId);
      if (existing) return res.json(existing);

      // Use the TalkOnce user's email if available
      const user = await storage.getUser(userId);
      const email = user?.email || `user-${userId}@talkonce.app`;

      const advertiser = await storage.createAdvertiser({ email, companyName, website, userId });
      res.json(advertiser);
    } catch (error: any) {
      if (error.code === "23505") {
        return res.status(409).json({ error: "Advertiser account already exists" });
      }
      console.error("Error creating advertiser:", error);
      res.status(500).json({ error: "Failed to create advertiser" });
    }
  });

  // Get advertiser by email (kept for legacy compatibility)
  app.get("/api/advertisers/by-email/:email", async (req, res) => {
    try {
      const { email } = req.params;
      const advertiser = await storage.getAdvertiserByEmail(email);
      
      if (!advertiser) {
        return res.status(404).json({ error: "Advertiser not found" });
      }

      res.json(advertiser);
    } catch (error) {
      console.error("Error fetching advertiser:", error);
      res.status(500).json({ error: "Failed to fetch advertiser" });
    }
  });

  // Get advertiser's campaigns
  app.get("/api/advertisers/:id/campaigns", async (req, res) => {
    try {
      const { id } = req.params;
      const campaigns = await storage.getAdvertiserCampaigns(id);
      res.json(campaigns);
    } catch (error) {
      console.error("Error fetching campaigns:", error);
      res.status(500).json({ error: "Failed to fetch campaigns" });
    }
  });

  // Create ad campaign
  app.post("/api/advertisers/:id/campaigns", async (req, res) => {
    try {
      const { id: advertiserId } = req.params;
      const { topicId, title, description, imageUrl, linkUrl, dailyBudget, totalBudget, costPerImpression, startDate, endDate } = req.body;
      
      if (!topicId || !title || !linkUrl || !dailyBudget || !totalBudget) {
        return res.status(400).json({ error: "Missing required fields" });
      }

      const campaign = await storage.createAdCampaign({
        advertiserId,
        topicId,
        title,
        description,
        imageUrl,
        linkUrl,
        dailyBudget: dailyBudget.toString(),
        totalBudget: totalBudget.toString(),
        costPerImpression: costPerImpression?.toString() || "0.01",
        startDate: startDate ? new Date(startDate) : undefined,
        endDate: endDate ? new Date(endDate) : undefined,
      });

      res.json(campaign);
    } catch (error) {
      console.error("Error creating campaign:", error);
      res.status(500).json({ error: "Failed to create campaign" });
    }
  });

  // Get campaign analytics
  app.get("/api/campaigns/:id/analytics", async (req, res) => {
    try {
      const { id } = req.params;
      const analytics = await storage.getCampaignAnalytics(id);
      res.json(analytics);
    } catch (error) {
      console.error("Error fetching analytics:", error);
      res.status(500).json({ error: "Failed to fetch analytics" });
    }
  });

  // Update campaign status
  app.patch("/api/campaigns/:id/status", async (req, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;
      
      if (!["draft", "active", "paused", "completed", "cancelled"].includes(status)) {
        return res.status(400).json({ error: "Invalid status" });
      }

      const campaign = await storage.updateCampaignStatus(id, status);
      res.json(campaign);
    } catch (error) {
      console.error("Error updating campaign status:", error);
      res.status(500).json({ error: "Failed to update campaign status" });
    }
  });

  // Pay for campaign with Stripe
  app.post("/api/campaigns/:id/pay/stripe", async (req, res) => {
    try {
      const Stripe = (await import("stripe")).default;
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
      
      const { id: campaignId } = req.params;
      const { amount, advertiserId } = req.body;

      if (!amount || !advertiserId) {
        return res.status(400).json({ error: "Amount and advertiser ID required" });
      }

      const paymentIntent = await stripe.paymentIntents.create({
        amount: Math.round(parseFloat(amount) * 100), // Convert to cents
        currency: "usd",
        metadata: { campaignId, advertiserId },
      });

      // Record payment
      await storage.createAdPayment({
        campaignId,
        advertiserId,
        amount: amount.toString(),
        method: "stripe",
        stripePaymentIntentId: paymentIntent.id,
      });

      res.json({ clientSecret: paymentIntent.client_secret });
    } catch (error) {
      console.error("Error creating Stripe payment:", error);
      res.status(500).json({ error: "Failed to create payment" });
    }
  });

  // Pay for campaign with QP
  app.post("/api/campaigns/:id/pay/qp", async (req, res) => {
    try {
      const { id: campaignId } = req.params;
      const { amount, advertiserId, userId } = req.body;

      if (!amount || !advertiserId || !userId) {
        return res.status(400).json({ error: "Amount, advertiser ID, and user ID required" });
      }

      // Check wallet balance
      const wallet = await storage.getWallet(userId);
      if (!wallet || parseFloat(wallet.balance) < parseFloat(amount)) {
        return res.status(400).json({ error: "Insufficient QP balance" });
      }

      // Deduct from wallet and create payment record
      await storage.updateWalletBalance(userId, -parseFloat(amount));
      
      await storage.createAdPayment({
        campaignId,
        advertiserId,
        amount: amount.toString(),
        method: "qp",
      });

      // Activate campaign
      await storage.updateCampaignStatus(campaignId, "active");

      res.json({ success: true });
    } catch (error) {
      console.error("Error processing QP payment:", error);
      res.status(500).json({ error: "Failed to process payment" });
    }
  });

  // Get user's ad preferences
  app.get("/api/user-ad-preferences", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const prefs = await storage.getUserAdPreferences(userId);
      res.json(prefs || { isAdFree: false });
    } catch (error) {
      console.error("Error fetching ad preferences:", error);
      res.status(500).json({ error: "Failed to fetch preferences" });
    }
  });

  // Update ad-free status (purchase ad-free)
  app.post("/api/user-ad-preferences/go-ad-free", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { months = 1 } = req.body;
      const adFreeUntil = new Date();
      adFreeUntil.setMonth(adFreeUntil.getMonth() + months);

      await storage.setUserAdFree(userId, adFreeUntil);
      res.json({ success: true, adFreeUntil });
    } catch (error) {
      console.error("Error setting ad-free:", error);
      res.status(500).json({ error: "Failed to go ad-free" });
    }
  });

  // Cleanup job for expired stories and messages - runs every 5 minutes
  setInterval(async () => {
    try {
      const [deletedStories, deletedEphemeralMessages, deletedOldMessages] = await Promise.all([
        storage.deleteExpiredStories(),
        storage.deleteExpiredMessages(),
        storage.deleteOldMessages(),
      ]);
      
      if (deletedStories > 0 || deletedEphemeralMessages > 0 || deletedOldMessages > 0) {
        console.log(`Cleanup: Deleted ${deletedStories} expired stories, ${deletedEphemeralMessages} ephemeral messages, ${deletedOldMessages} old messages (3+ days)`);
      }
    } catch (error) {
      console.error('Error running cleanup job:', error);
    }
  }, 5 * 60 * 1000); // Run every 5 minutes

  const httpServer = createServer(app);
  
  // Initialize WebSocket server
  wsService.initialize(httpServer);
  
  return httpServer;
}
