import { db } from "./db";
import { users, conversations, messages } from "@shared/schema";

async function seed() {
  console.log("Seeding database...");

  const testUsers = await db.insert(users).values([
    {
      displayName: "Alice_1234",
      avatarColor: "220 90% 56%",
      isOnline: true,
    },
    {
      displayName: "Bob_5678",
      avatarColor: "168 76% 42%",
      isOnline: false,
    },
    {
      displayName: "Charlie_9012",
      avatarColor: "280 65% 60%",
      isOnline: true,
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
  console.log("Seed completed!");
  
  process.exit(0);
}

seed().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
