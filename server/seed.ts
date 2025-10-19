import { db } from "./db";
import { users, conversations, messages, friendRequests } from "@shared/schema";
import bcrypt from "bcryptjs";

async function seed() {
  console.log("Seeding database...");

  const password = await bcrypt.hash("password123", 10);

  const testUsers = await db.insert(users).values([
    {
      displayName: "alice",
      avatarColor: "220 90% 56%",
      isOnline: true,
      passwordHash: password,
      isAnonymous: false,
    },
    {
      displayName: "bob",
      avatarColor: "168 76% 42%",
      isOnline: false,
      passwordHash: password,
      isAnonymous: false,
    },
    {
      displayName: "charlie",
      avatarColor: "280 65% 60%",
      isOnline: true,
      passwordHash: password,
      isAnonymous: false,
    },
    {
      displayName: "diana",
      avatarColor: "350 80% 55%",
      isOnline: true,
      passwordHash: password,
      isAnonymous: false,
    },
    {
      displayName: "evan",
      avatarColor: "120 70% 50%",
      isOnline: false,
      passwordHash: password,
      isAnonymous: false,
    },
  ]).returning();

  console.log("Created test users:", testUsers.map(u => u.displayName));

  const testConversations = await db.insert(conversations).values([
    {
      user1Id: testUsers[0].id,
      user2Id: testUsers[1].id,
    },
    {
      user1Id: testUsers[0].id,
      user2Id: testUsers[2].id,
    },
  ]).returning();

  console.log("Created test conversations");

  await db.insert(messages).values([
    {
      conversationId: testConversations[0].id,
      senderId: testUsers[1].id,
      content: "Hey! How are you doing?",
    },
    {
      conversationId: testConversations[0].id,
      senderId: testUsers[0].id,
      content: "I'm great, thanks for asking! How about you?",
    },
    {
      conversationId: testConversations[1].id,
      senderId: testUsers[2].id,
      content: "Did you see the game last night?",
    },
  ]);

  console.log("Created test messages");

  await db.insert(friendRequests).values([
    {
      senderId: testUsers[0].id,
      receiverId: testUsers[1].id,
      status: "accepted",
    },
    {
      senderId: testUsers[0].id,
      receiverId: testUsers[2].id,
      status: "accepted",
    },
    {
      senderId: testUsers[0].id,
      receiverId: testUsers[3].id,
      status: "accepted",
    },
    {
      senderId: testUsers[4].id,
      receiverId: testUsers[0].id,
      status: "pending",
    },
  ]);

  console.log("Created friend requests");
  console.log("Seed completed!");
  console.log("\nTest accounts (password: password123):");
  console.log("- alice");
  console.log("- bob");
  console.log("- charlie");
  console.log("- diana");
  console.log("- evan");
  
  process.exit(0);
}

seed().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
