import { config } from "dotenv";
config({ path: ".env" });

async function main() {
  const { eq, and, asc } = await import("drizzle-orm");
  const { db } = await import("@/db/client");
  const { shops, shopSettings, users } = await import("@/db/schema");
  const { hashPassword } = await import("@/modules/auth/password");
  const { login } = await import("@/modules/auth/service");

  const username = (process.argv[2] || process.env.SEED_OWNER_USERNAME || "admin@billing.com").trim().toLowerCase();
  const password = process.argv[3] || process.env.SEED_OWNER_PASSWORD || "Admin@123";
  const name = process.argv[4] || "Admin";

  console.log(`Seeding user: ${username}`);

  // Find or create shop
  let [shop] = await db
    .select()
    .from(shops)
    .orderBy(asc(shops.createdAt), asc(shops.id))
    .limit(1);

  if (!shop) {
    console.log("No shop found, creating default shop...");
    const [newShop] = await db.insert(shops).values({ name: "Billing Shop" }).returning();
    await db.insert(shopSettings).values({ shopId: newShop.id });
    shop = newShop;
  }

  const passwordHash = await hashPassword(password);

  // Check if user already exists
  const [existingUser] = await db
    .select()
    .from(users)
    .where(and(eq(users.shopId, shop.id), eq(users.username, username)))
    .limit(1);

  if (existingUser) {
    console.log(`User ${username} already exists. Updating password and unlocking...`);
    await db
      .update(users)
      .set({
        passwordHash,
        isActive: true,
        failedAttempts: 0,
        lockedUntil: null,
      })
      .where(eq(users.id, existingUser.id));
    console.log("User updated successfully.");
  } else {
    console.log(`Creating new user ${username} with role OWNER...`);
    await db.insert(users).values({
      shopId: shop.id,
      name,
      username,
      passwordHash,
      role: "OWNER",
      isActive: true,
    });
    console.log("User created successfully.");
  }

  // Verify login works
  console.log("Verifying credentials with login service...");
  const authResult = await login(username, password);
  console.log(`Verification succeeded! Token generated for user ID: ${authResult.ctx.userId} (Role: ${authResult.ctx.role})`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Failed to seed user:", err);
    process.exit(1);
  });
