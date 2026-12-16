const frontendArg = process.argv[2]?.trim();
const backendArg = process.argv[3]?.trim();

if (backendArg && backendArg.startsWith("http")) {
  process.env.BETTER_AUTH_URL = backendArg.replace(/\/+$/, "");
}

if (frontendArg && frontendArg.startsWith("http")) {
  const existing = process.env.FRONTEND_URL ?? "";
  const cleanFrontend = frontendArg.replace(/\/+$/, "");
  process.env.FRONTEND_URL = existing ? `${cleanFrontend},${existing}` : cleanFrontend;
}

async function main() {
  const { auth, setOnResetPasswordGenerated } = await import("../src/config/auth.js");
  const { getTrustedOrigins } = await import("../src/config/env.js");
  const { prisma, disconnectPrisma } = await import("../src/database/prisma.js");

  const frontendUrl =
    frontendArg && frontendArg.startsWith("http")
      ? frontendArg.replace(/\/+$/, "")
      : (getTrustedOrigins()[0] ?? "http://localhost:3000");
  const redirectTo = `${frontendUrl}/reset-password`;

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

  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    console.log("Reset emails were dispatched via SMTP.");
  } else if (process.env.RESEND_API_KEY) {
    console.log("Reset emails were dispatched via Resend.");
  } else {
    console.log("Note: No SMTP/Resend configured, so emails were not sent automatically.");
  }

  await disconnectPrisma();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
