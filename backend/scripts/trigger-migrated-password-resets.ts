import { auth, setOnResetPasswordGenerated } from "../src/config/auth.js";
import { getTrustedOrigins } from "../src/config/env.js";
import { prisma, disconnectPrisma } from "../src/database/prisma.js";

async function main() {
  const frontendUrl = getTrustedOrigins()[0] ?? "http://localhost:3000";
  const redirectTo = `${frontendUrl.replace(/\/+$/, "")}/reset-password`;

  // Find all users who do NOT have a credential password set yet (migrated Firebase accounts)
  const users = await prisma.user.findMany({
    where: { isActive: true },
    include: { accounts: { where: { providerId: "credential" } } },
    orderBy: { createdAt: "asc" },
  });

  const migratedUsers = users.filter(
    (u) => u.accounts.length === 0 || !u.accounts.some((a) => Boolean(a.password))
  );

  if (migratedUsers.length === 0) {
    console.log("All active users already have passwords configured.");
    await disconnectPrisma();
    return;
  }

  const generated: Array<{ email: string; role: string; url: string }> = [];
  setOnResetPasswordGenerated(({ email, url }) => {
    const u = migratedUsers.find((m) => m.email.toLowerCase() === email.toLowerCase());
    generated.push({ email, role: u?.role ?? "student", url });
  });

  console.log(`Triggering password resets for ${migratedUsers.length} migrated account(s)...\n`);

  for (const user of migratedUsers) {
    // Ensure a credential Account row exists so Better Auth's resetPassword can update it
    if (user.accounts.length === 0) {
      await prisma.account.create({
        data: {
          accountId: user.id,
          providerId: "credential",
          userId: user.id,
          password: null,
        },
      });
    }

    await auth.api.requestPasswordReset({
      body: {
        email: user.email,
        redirectTo,
      },
    });
  }

  setOnResetPasswordGenerated(null);

  console.log("=== Password Reset Links (valid 24 hours) ===");
  for (const item of generated) {
    console.log(`[${item.role.toUpperCase()}] ${item.email}`);
    console.log(`  -> ${item.url}\n`);
  }

  if (process.env.RESEND_API_KEY) {
    console.log("Reset emails were also dispatched via Resend.");
  } else {
    console.log(
      "Note: RESEND_API_KEY is not set, so emails were not sent automatically. Share the links above with your users."
    );
  }

  await disconnectPrisma();
}

main().catch(async (err) => {
  console.error(err);
  await disconnectPrisma();
  process.exit(1);
});
