import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { ObjectStorageService, ObjectNotFoundError } from "./objectStorage";
import { insertUserSchema, insertConversationSchema, insertMessageSchema, insertPaymentSchema, insertFriendRequestSchema, type FriendRequest } from "@shared/schema";
import { wsService } from "./websocket";
import bcrypt from "bcryptjs";

export async function registerRoutes(app: Express): Promise<Server> {
  const userIdToLocalId = new Map<string, string>();
  const localIdToUserId = new Map<string, string>();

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

  // Cleanup old anonymous users every hour
  setInterval(async () => {
    try {
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const allUsers = await storage.getAllUsers();
      
      for (const user of allUsers) {
        if (user.isAnonymous && user.displayName.startsWith('user_') && user.lastSeen && new Date(user.lastSeen) < oneDayAgo) {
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

  // Validate if a user ID exists in database
  app.post("/api/auth/validate", async (req, res) => {
    try {
      const { userId } = req.body;
      
      if (!userId) {
        return res.status(400).json({ error: "User ID required" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      // Update online status and last seen
      await storage.updateUserOnlineStatus(user.id, true);

      // CRITICAL: Add user back to in-memory maps so subsequent API calls work
      const localUserId = req.headers["x-user-id"] as string;
      if (localUserId) {
        userIdToLocalId.set(user.id, localUserId);
        localIdToUserId.set(localUserId, user.id);
      }

      const { passwordHash, ...userWithoutPassword } = user;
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
      const { username, password } = req.body;

      if (!username || !password) {
        return res.status(400).json({ error: "Username and password are required" });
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

      const localUserId = req.headers["x-user-id"] as string;
      if (localUserId) {
        userIdToLocalId.set(user.id, localUserId);
        localIdToUserId.set(localUserId, user.id);
      }

      await storage.updateUserOnlineStatus(user.id, true);

      const { passwordHash: _, ...userWithoutPassword } = user;
      res.json(userWithoutPassword);
    } catch (error) {
      console.error("Error in login:", error);
      res.status(500).json({ error: "Failed to log in" });
    }
  });

  app.get("/api/users", async (req, res) => {
    try {
      const users = await storage.getAllUsers();
      const usersWithoutPasswords = users.map(({ passwordHash, ...user }) => user);
      res.json(usersWithoutPasswords);
    } catch (error) {
      console.error("Error fetching users:", error);
      res.status(500).json({ error: "Failed to fetch users" });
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
      const { userId } = req.params;
      const { publicKey } = req.body;

      if (!publicKey) {
        return res.status(400).json({ error: "Public key is required" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      await storage.updateUserPublicKey(userId, publicKey);

      res.json({ success: true });
    } catch (error) {
      console.error("Error updating public key:", error);
      res.status(500).json({ error: "Failed to update public key" });
    }
  });

  app.get("/api/conversations", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const userId = await resolveUserId(headerUserId);
      if (!userId) {
        return res.json([]);
      }
      const conversations = await storage.getUserConversations(userId);
      res.json(conversations);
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
      const { conversationId } = req.params;
      const messages = await storage.getConversationMessages(conversationId);
      res.json(messages);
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

      const message = await storage.createMessage(messageData);

      const conversation = await storage.getConversation(messageData.conversationId);
      if (conversation && !conversation.isGroup) {
        // For 1-on-1 conversations
        const recipientId = conversation.user1Id === currentUserId
          ? conversation.user2Id
          : conversation.user1Id;

        if (recipientId) {
          const recipientLocalId = userIdToLocalId.get(recipientId);
          if (recipientLocalId) {
            wsService.notifyNewMessage(conversation.id, currentUserId, recipientId, message);
          }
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
        requests.map(async (req) => {
          const sender = await storage.getUser(req.senderId);
          const receiver = await storage.getUser(req.receiverId);
          return {
            ...req,
            sender,
            receiver,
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
      const friendsWithoutPasswords = friends.map(({ passwordHash, ...friend }) => friend);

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

  app.post("/api/wallet/send", async (req, res) => {
    try {
      const headerUserId = req.headers["x-user-id"] as string;
      const fromUserId = await resolveUserId(headerUserId);
      if (!fromUserId) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      const { toUserId, amount } = req.body;

      if (!toUserId || !amount || parseFloat(amount) <= 0) {
        return res.status(400).json({ error: "Invalid recipient or amount" });
      }

      const transaction = await storage.sendMoney(fromUserId, toUserId, amount);
      const wallet = await storage.getOrCreateWallet(fromUserId);

      res.json({ transaction, wallet });
    } catch (error: any) {
      console.error("Error sending money:", error);
      res.status(500).json({ error: error.message || "Failed to send money" });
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

      const { name, description, memberIds, avatarColor } = req.body;
      
      if (!name || !memberIds || !Array.isArray(memberIds)) {
        return res.status(400).json({ error: "Invalid group data" });
      }

      const group = await storage.createGroup({
        name,
        description: description || null,
        creatorId: currentUserId,
        avatarColor: avatarColor || "220 90% 56%",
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

  // Admin: Get database status
  app.get("/api/admin/db-status", async (_req, res) => {
    try {
      const testUsers = await storage.getAllUsers();
      const authenticatedUsers = testUsers.filter(u => !u.isAnonymous);
      const friendRequests = await storage.getAllFriendRequests();
      
      res.json({
        totalUsers: testUsers.length,
        authenticatedUsers: authenticatedUsers.map(u => ({
          displayName: u.displayName,
          email: u.email,
          isAnonymous: u.isAnonymous,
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

      // Create NFT profile pictures (free and paid)
      const allNfts = [
        // FREE NFTs (price: 0)
        {
          name: "Cosmic Swirl",
          description: "A mesmerizing cosmic pattern perfect for your profile",
          imageUrl: "/attached_assets/generated_images/Cosmic_swirl_nebula_avatar_ce2953a6.png",
          rarity: "common",
          price: 0, // Free!
          totalSupply: 0, // Unlimited
        },
        {
          name: "Rainbow Burst",
          description: "Vibrant colors exploding in harmony",
          imageUrl: "/attached_assets/generated_images/Rainbow_burst_avatar_8b0516ef.png",
          rarity: "common",
          price: 0,
          totalSupply: 0,
        },
        {
          name: "Neon Dreams",
          description: "Electric hues for the modern digital citizen",
          imageUrl: "/attached_assets/generated_images/Neon_cyberpunk_avatar_7ad7345b.png",
          rarity: "rare",
          price: 0,
          totalSupply: 0,
        },
        {
          name: "Azure Waves",
          description: "Calm and collected, like the ocean at dawn",
          imageUrl: "/attached_assets/generated_images/Azure_waves_avatar_ad3cba21.png",
          rarity: "common",
          price: 0,
          totalSupply: 0,
        },
        {
          name: "Golden Aura",
          description: "Radiate confidence with this premium look",
          imageUrl: "/attached_assets/generated_images/Golden_aura_avatar_4ad397b4.png",
          rarity: "epic",
          price: 0,
          totalSupply: 0,
        },
        // PAID NFTs
        {
          name: "Quantum Flux",
          description: "Harness the power of quantum mechanics",
          imageUrl: "/attached_assets/stock_images/abstract_colorful_av_f8b4df10.jpg",
          rarity: "rare",
          price: 500, // $5.00
          totalSupply: 100,
        },
        {
          name: "Crystal Matrix",
          description: "Crystalline structures from another dimension",
          imageUrl: "/attached_assets/stock_images/abstract_colorful_av_94a77421.jpg",
          rarity: "rare",
          price: 750, // $7.50
          totalSupply: 50,
        },
        {
          name: "Void Walker",
          description: "Step into the void and emerge transformed",
          imageUrl: "/attached_assets/stock_images/abstract_colorful_av_6bd3f26d.jpg",
          rarity: "epic",
          price: 1500, // $15.00
          totalSupply: 25,
        },
        {
          name: "Stellar Genesis",
          description: "Witness the birth of a star",
          imageUrl: "/attached_assets/stock_images/abstract_colorful_av_21646bbf.jpg",
          rarity: "epic",
          price: 2000, // $20.00
          totalSupply: 20,
        },
        {
          name: "Ethereal Crown",
          description: "Crowned with otherworldly energy",
          imageUrl: "/attached_assets/stock_images/abstract_colorful_av_7a468d5f.jpg",
          rarity: "legendary",
          price: 5000, // $50.00
          totalSupply: 10,
        },
        {
          name: "Omega Singularity",
          description: "The rarest of them all - pure quantum essence",
          imageUrl: "/attached_assets/stock_images/abstract_colorful_av_f8b4df10.jpg",
          rarity: "legendary",
          price: 10000, // $100.00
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
            const priceLabel = nftData.price === 0 ? "free" : `$${(nftData.price / 100).toFixed(2)}`;
            logs.push(`✅ Created NFT: ${nftData.name} (${nftData.rarity}, ${priceLabel})`);
            nftCount++;
          } else {
            logs.push(`✓ NFT already exists: ${nftData.name}`);
          }
        } catch (error) {
          logs.push(`❌ Error creating NFT ${nftData.name}: ${error}`);
        }
      }

      logs.push(`\n📊 Summary: Created ${createdCount} users, ${relationshipCount} friendships, ${pendingCount} pending requests, and ${nftCount} NFTs`);
      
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

  const httpServer = createServer(app);
  
  // Initialize WebSocket server
  wsService.initialize(httpServer);
  
  return httpServer;
}
