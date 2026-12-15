import { auth } from "../src/config/auth.js";
import { prisma, disconnectPrisma } from "../src/database/prisma.js";

async function main() {
  const email = (process.env.ADMIN_BOOTSTRAP_EMAIL ?? "admin@example.com").toLowerCase();
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;

  if (!password) {
    console.error("Missing ADMIN_BOOTSTRAP_PASSWORD environment variable.");
    process.exit(1);
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  let userId: string;

  if (!existing) {
    const res = await auth.api.signUpEmail({
      body: {
        name: "Platform Administrator",
        email,
        password,
      },
    });
    userId = res.user.id;
  } else {
    userId = existing.id;
  }

  await prisma.user.update({
    where: { id: userId },
    data: { role: "admin", isActive: true, emailVerified: true },
  });

  await prisma.platformSetting.upsert({
    where: { key: "max_heartbeat_cap_seconds" },
    update: {},
    create: { key: "max_heartbeat_cap_seconds", value: 45, updatedBy: userId },
  });

  await prisma.platformSetting.upsert({
    where: { key: "inactivity_timeout_seconds" },
    update: {},
    create: { key: "inactivity_timeout_seconds", value: 60, updatedBy: userId },
  });

  console.log(`Admin account ready: ${email} (${userId})`);
  await disconnectPrisma();
}

main().catch(async (err) => {
  console.error(err);
  await disconnectPrisma();
  process.exit(1);
});
