import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { db } from "./db";
import { users, friendRequests } from "@shared/schema";
import { sql, eq, and } from "drizzle-orm";
import bcrypt from "bcryptjs";

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  // Auto-seed database with test users on startup
  try {
    log("🌱 Checking database seed status...");
    
    // Create test users if they don't exist (individual checks)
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
      const existing = await db.select().from(users).where(
        eq(users.displayName, userData.displayName)
      );
      
      if (existing.length === 0) {
        await db.insert(users).values({
          ...userData,
          isOnline: false,
          passwordHash: password,
          isAnonymous: false,
        });
        createdCount++;
      }
    }
    
    if (createdCount > 0) {
      log(`✅ Created ${createdCount} test users (password: password123)`);
    } else {
      log("✓ All test users already exist");
    }

    // Create friend relationships between test users
    const testUsers = await db.select().from(users).where(
      sql`${users.displayName} IN ('alice', 'bob', 'charlie', 'diana', 'evan')`
    );

    const userMap: Record<string, string> = {};
    testUsers.forEach(u => {
      userMap[u.displayName] = u.id;
    });

    // Define relationships to create - these are BIDIRECTIONAL for friendships
    const relationships = [
      { sender: "alice", receiver: "bob", status: "accepted" as const },
      { sender: "alice", receiver: "charlie", status: "accepted" as const },
      { sender: "alice", receiver: "diana", status: "accepted" as const },
      { sender: "bob", receiver: "charlie", status: "accepted" as const },
      { sender: "charlie", receiver: "diana", status: "accepted" as const },
      { sender: "diana", receiver: "evan", status: "accepted" as const },
      { sender: "bob", receiver: "evan", status: "accepted" as const },
    ];

    let relationshipCount = 0;
    for (const rel of relationships) {
      // Only create if both users exist
      if (!userMap[rel.sender] || !userMap[rel.receiver]) {
        continue;
      }

      // Check if relationship already exists (in either direction)
      const existing = await db.select().from(friendRequests).where(
        and(
          eq(friendRequests.senderId, userMap[rel.sender]),
          eq(friendRequests.receiverId, userMap[rel.receiver])
        )
      );

      if (existing.length === 0) {
        await db.insert(friendRequests).values({
          senderId: userMap[rel.sender],
          receiverId: userMap[rel.receiver],
          status: rel.status,
        });
        relationshipCount++;
      }
    }

    if (relationshipCount > 0) {
      log(`✅ Created ${relationshipCount} friend relationships`);
    } else {
      log("✓ All friend relationships already exist");
    }
  } catch (error) {
    log(`⚠️  Seed error (non-fatal): ${error}`);
  }

  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, () => {
    log(`serving on port ${port}`);
  });
})();
