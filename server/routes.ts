import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { ObjectStorageService, ObjectNotFoundError } from "./objectStorage";
import { insertUserSchema, insertConversationSchema, insertMessageSchema, insertPaymentSchema } from "@shared/schema";
import { wsService } from "./websocket";
import bcrypt from "bcryptjs";

export async function registerRoutes(app: Express): Promise<Server> {
  const userIdToLocalId = new Map<string, string>();
  const localIdToUserId = new Map<string, string>();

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
      const { email, password, displayName } = req.body;

      if (!email || !password || !displayName) {
        return res.status(400).json({ error: "Email, password, and display name are required" });
      }

      const existingUser = await storage.getUserByEmail(email);
      if (existingUser) {
        return res.status(400).json({ error: "Email already registered" });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const avatarColor = `${Math.floor(Math.random() * 360)} ${70 + Math.floor(Math.random() * 20)}% ${40 + Math.floor(Math.random() * 30)}%`;

      const user = await storage.createAuthUser(email, displayName, passwordHash, avatarColor);
      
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
      const { email, password } = req.body;

      if (!email || !password) {
        return res.status(400).json({ error: "Email and password are required" });
      }

      const user = await storage.getUserByEmail(email);
      if (!user || !user.passwordHash) {
        return res.status(401).json({ error: "Invalid email or password" });
      }

      const isValidPassword = await bcrypt.compare(password, user.passwordHash);
      if (!isValidPassword) {
        return res.status(401).json({ error: "Invalid email or password" });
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

  app.get("/api/conversations", async (req, res) => {
    try {
      const localUserId = req.headers["x-user-id"] as string;
      if (!localUserId || !localIdToUserId.has(localUserId)) {
        return res.json([]);
      }

      const userId = localIdToUserId.get(localUserId)!;
      const conversations = await storage.getUserConversations(userId);
      res.json(conversations);
    } catch (error) {
      console.error("Error fetching conversations:", error);
      res.status(500).json({ error: "Failed to fetch conversations" });
    }
  });

  app.post("/api/conversations", async (req, res) => {
    try {
      const localUserId = req.headers["x-user-id"] as string;
      if (!localUserId || !localIdToUserId.has(localUserId)) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const currentUserId = localIdToUserId.get(localUserId)!;
      const { otherUserId } = req.body;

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
      const localUserId = req.headers["x-user-id"] as string;
      if (!localUserId || !localIdToUserId.has(localUserId)) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const currentUserId = localIdToUserId.get(localUserId)!;
      const messageData = insertMessageSchema.parse({
        ...req.body,
        senderId: currentUserId,
      });

      const message = await storage.createMessage(messageData);

      const conversation = await storage.getConversation(messageData.conversationId);
      if (conversation) {
        const recipientId = conversation.user1Id === currentUserId
          ? conversation.user2Id
          : conversation.user1Id;

        const recipientLocalId = userIdToLocalId.get(recipientId);
        if (recipientLocalId) {
          wsService.notifyNewMessage(conversation.id, currentUserId, recipientId, message);
        }
      }

      res.json(message);
    } catch (error) {
      console.error("Error creating message:", error);
      res.status(500).json({ error: "Failed to create message" });
    }
  });

  app.post("/api/payments", async (req, res) => {
    try {
      const localUserId = req.headers["x-user-id"] as string;
      if (!localUserId || !localIdToUserId.has(localUserId)) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const currentUserId = localIdToUserId.get(localUserId)!;
      const paymentData = insertPaymentSchema.parse({
        ...req.body,
        fromUserId: currentUserId,
      });

      const payment = await storage.createPayment({
        ...paymentData,
        status: "completed",
      });

      res.json(payment);
    } catch (error) {
      console.error("Error creating payment:", error);
      res.status(500).json({ error: "Failed to create payment" });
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

  const httpServer = createServer(app);
  
  return httpServer;
}
