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
    const existingUsers = await db.select().from(users).where(
      sql`${users.displayName} IN ('alice', 'bob', 'charlie', 'diana', 'evan')`
    );

    if (existingUsers.length === 0) {
      log("🌱 Seeding database with test users...");
      const password = await bcrypt.hash("password123", 10);

      await db.insert(users).values([
        {
          email: "alice@test.com",
          displayName: "alice",
          avatarColor: "220 90% 56%",
          isOnline: false,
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
          isOnline: false,
          passwordHash: password,
          isAnonymous: false,
        },
        {
          email: "diana@test.com",
          displayName: "diana",
          avatarColor: "350 80% 55%",
          isOnline: false,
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
      ]);
      
      log("✅ Test users created (password: password123)");
    }

    // Check and create friend relationships (run independently of user creation)
    const testUsers = await db.select().from(users).where(
      sql`${users.displayName} IN ('alice', 'bob', 'charlie', 'diana', 'evan')`
    );

    if (testUsers.length === 5) {
      const userMap: Record<string, string> = {};
      testUsers.forEach(u => {
        userMap[u.displayName] = u.id;
      });

      // Check if friend relationships already exist
      const existingRelationships = await db.select().from(friendRequests).where(
        sql`${friendRequests.senderId} IN (${userMap.alice}, ${userMap.bob}, ${userMap.charlie})`
      );

      if (existingRelationships.length === 0) {
        // Create friend relationships (accepted friend requests)
        await db.insert(friendRequests).values([
          // alice <-> bob (friends)
          {
            senderId: userMap.alice,
            receiverId: userMap.bob,
            status: "accepted",
          },
          // alice <-> charlie (friends)
          {
            senderId: userMap.alice,
            receiverId: userMap.charlie,
            status: "accepted",
          },
          // bob <-> diana (friends)
          {
            senderId: userMap.bob,
            receiverId: userMap.diana,
            status: "accepted",
          },
          // charlie -> evan (pending request)
          {
            senderId: userMap.charlie,
            receiverId: userMap.evan,
            status: "pending",
          },
        ]);

        log("✅ Friend relationships created");
      }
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
