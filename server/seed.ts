import { db } from "./db";
import { users, conversations, messages, friendRequests } from "@shared/schema";
import { sql } from "drizzle-orm";
import bcrypt from "bcryptjs";

async function seed() {
  console.log("Seeding database...");

  const password = await bcrypt.hash("password123", 10);

  // Delete existing test data (recreate fresh data each time)
  // Use raw SQL to handle cascading deletes
  await db.execute(sql`
    DELETE FROM messages 
    WHERE conversation_id IN (
      SELECT id FROM conversations 
      WHERE user1_id IN (SELECT id FROM users WHERE display_name IN ('alice', 'bob', 'charlie', 'diana', 'evan'))
         OR user2_id IN (SELECT id FROM users WHERE display_name IN ('alice', 'bob', 'charlie', 'diana', 'evan'))
    )
  `);
  
  await db.execute(sql`
    DELETE FROM conversations 
    WHERE user1_id IN (SELECT id FROM users WHERE display_name IN ('alice', 'bob', 'charlie', 'diana', 'evan'))
       OR user2_id IN (SELECT id FROM users WHERE display_name IN ('alice', 'bob', 'charlie', 'diana', 'evan'))
  `);
  
  await db.execute(sql`
    DELETE FROM friend_requests 
    WHERE sender_id IN (SELECT id FROM users WHERE display_name IN ('alice', 'bob', 'charlie', 'diana', 'evan'))
       OR receiver_id IN (SELECT id FROM users WHERE display_name IN ('alice', 'bob', 'charlie', 'diana', 'evan'))
  `);
  
  await db.execute(sql`
    DELETE FROM users WHERE display_name IN ('alice', 'bob', 'charlie', 'diana', 'evan')
  `);

  const testUsers = await db.insert(users).values([
    {
      email: "alice@test.com",
      displayName: "alice",
      avatarColor: "220 90% 56%",
      isOnline: true,
      passwordHash: password,
      isAnonymous: false,
    },
    {
      email: "bob@test.com",
      displayName: "bob",
      avatarColor: "168 76% 42%",
      isOnline: false,
      passwordHash: password,
      isAnonymous: false,
    },
    {
      email: "charlie@test.com",
      displayName: "charlie",
      avatarColor: "280 65% 60%",
      isOnline: true,
      passwordHash: password,
      isAnonymous: false,
    },
    {
      email: "diana@test.com",
      displayName: "diana",
      avatarColor: "350 80% 55%",
      isOnline: true,
      passwordHash: password,
      isAnonymous: false,
    },
    {
      email: "evan@test.com",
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
    // Alice's friends (accepted)
    {
      senderId: testUsers[0].id, // alice
      receiverId: testUsers[1].id, // bob
      status: "accepted",
    },
    {
      senderId: testUsers[0].id, // alice
      receiverId: testUsers[2].id, // charlie
      status: "accepted",
    },
    {
      senderId: testUsers[0].id, // alice
      receiverId: testUsers[3].id, // diana
      status: "accepted",
    },
    // Bob's additional friends
    {
      senderId: testUsers[2].id, // charlie
      receiverId: testUsers[1].id, // bob
      status: "accepted",
    },
    {
      senderId: testUsers[4].id, // evan
      receiverId: testUsers[1].id, // bob
      status: "accepted",
    },
    // Charlie's additional friends
    {
      senderId: testUsers[3].id, // diana
      receiverId: testUsers[2].id, // charlie
      status: "accepted",
    },
    // Diana's additional friends
    {
      senderId: testUsers[4].id, // evan
      receiverId: testUsers[3].id, // diana
      status: "accepted",
    },
    // Pending requests
    {
      senderId: testUsers[4].id, // evan
      receiverId: testUsers[0].id, // alice (evan wants to be friends with alice)
      status: "pending",
    },
    {
      senderId: testUsers[1].id, // bob
      receiverId: testUsers[3].id, // diana (bob wants to be friends with diana)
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
