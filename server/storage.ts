import { db } from "./db";
import { users, conversations, messages, payments } from "@shared/schema";
import type { User, InsertUser, Conversation, InsertConversation, Message, InsertMessage, Payment, InsertPayment, ConversationWithUser, MessageWithSender } from "@shared/schema";
import { eq, and, or, desc } from "drizzle-orm";

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserByDisplayName(displayName: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  createAuthUser(email: string | null, displayName: string, passwordHash: string, avatarColor: string): Promise<User>;
  getAllUsers(): Promise<User[]>;
  updateUserOnlineStatus(userId: string, isOnline: boolean): Promise<void>;
  getUserByLocalId(localId: string): Promise<User | undefined>;
  
  getConversation(id: string): Promise<Conversation | undefined>;
  getConversationByUsers(user1Id: string, user2Id: string): Promise<Conversation | undefined>;
  createConversation(conversation: InsertConversation): Promise<Conversation>;
  getUserConversations(userId: string): Promise<ConversationWithUser[]>;
  
  getMessage(id: string): Promise<Message | undefined>;
  getConversationMessages(conversationId: string): Promise<MessageWithSender[]>;
  createMessage(message: InsertMessage): Promise<Message>;
  markMessagesAsRead(conversationId: string, userId: string): Promise<void>;
  
  createPayment(payment: InsertPayment): Promise<Payment>;
  getUserPayments(userId: string): Promise<Payment[]>;
}

export class DatabaseStorage implements IStorage {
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

  async getUserByEmail(email: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.email, email)).limit(1);
    return result[0];
  }

  async getUserByDisplayName(displayName: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.displayName, displayName)).limit(1);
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

  async getUserByLocalId(localId: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.id, localId)).limit(1);
    return result[0];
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

    const conversationsWithUsers = await Promise.all(
      userConvos.map(async (convo) => {
        const otherUserId = convo.user1Id === userId ? convo.user2Id : convo.user1Id;
        const otherUser = await this.getUser(otherUserId);

        const lastMessageResult = await db
          .select()
          .from(messages)
          .where(eq(messages.conversationId, convo.id))
          .orderBy(desc(messages.createdAt))
          .limit(1);

        const unreadMessages = await db
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.conversationId, convo.id),
              eq(messages.isRead, false),
              eq(messages.senderId, otherUserId)
            )
          );

        return {
          ...convo,
          otherUser: otherUser!,
          lastMessage: lastMessageResult[0],
          unreadCount: unreadMessages.length,
        };
      })
    );

    return conversationsWithUsers.sort((a, b) => {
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
        const sender = await this.getUser(msg.senderId);
        return {
          ...msg,
          sender: sender!,
        };
      })
    );

    return messagesWithSenders;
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
}

export const storage = new DatabaseStorage();
