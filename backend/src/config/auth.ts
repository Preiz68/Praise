import nodemailer from "nodemailer";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { env, getTrustedOrigins } from "./env.js";
import { prisma } from "../database/prisma.js";
import { logger } from "../utils/logger.js";

// Optional hook used by scripts/trigger-migrated-password-resets.ts to capture generated links
export let onResetPasswordGenerated:
  | ((payload: { email: string; url: string; token: string }) => void)
  | null = null;

export function setOnResetPasswordGenerated(
  fn: ((payload: { email: string; url: string; token: string }) => void) | null
) {
  onResetPasswordGenerated = fn;
}

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  basePath: "/api/auth",
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: getTrustedOrigins(),
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    autoSignIn: true,
    resetPasswordTokenExpiresIn: 60 * 60 * 24, // 24 hours for migrated users
    async sendResetPassword({ user, url, token }) {
      if (onResetPasswordGenerated) {
        onResetPasswordGenerated({ email: user.email, url, token });
      }

      const smtpUser = process.env.SMTP_USER?.trim();
      const smtpPass = process.env.SMTP_PASS?.trim();
      const resendKey = process.env.RESEND_API_KEY?.trim();
      const emailFrom =
        process.env.EMAIL_FROM?.trim() ||
        (smtpUser ? `Praevail <${smtpUser}>` : "Praevail <onboarding@resend.dev>");

      const subject = "Reset your Praevail password";
      const html = `<p>Hello ${user.name || "Student"},</p><p>Click the link below to set a new password for your Praevail account:</p><p><a href="${url}">Reset Password</a></p><p>This link expires in 24 hours.</p>`;

      if (smtpUser && smtpPass) {
        const host = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
        const port = Number(process.env.SMTP_PORT || 465);
        const transporter = nodemailer.createTransport({
          host,
          port,
          secure: port === 465,
          auth: { user: smtpUser, pass: smtpPass },
        });
        await transporter.sendMail({
          from: emailFrom,
          to: user.email,
          subject,
          html,
        });
      } else if (resendKey) {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: emailFrom,
            to: [user.email],
            subject,
            html,
          }),
        });
        if (!res.ok) {
          logger.warn("Resend password reset email failed", {
            email: user.email,
            status: res.status,
          });
        }
      } else {
        logger.info("Password reset requested (no SMTP_USER/SMTP_PASS or RESEND_API_KEY configured)", {
          email: user.email,
        });
      }
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 5, // 5 days (matches existing SESSION_MAX_AGE_SECONDS)
    updateAge: 60 * 60 * 24, // Refresh expiry once per day on active use
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5,
    },
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "student",
        input: false, // Server-enforced: clients cannot self-assign admin role
      },
      isActive: {
        type: "boolean",
        required: false,
        defaultValue: true,
        input: false,
      },
    },
  },
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          await prisma.userProfile
            .upsert({
              where: { userId: user.id },
              update: {},
              create: {
                userId: user.id,
                registeredSubjectIds: [],
                lastActiveAt: new Date(),
              },
            })
            .catch(() => {});
        },
      },
    },
  },
  rateLimit: {
    enabled: env.NODE_ENV === "production",
    window: 60,
    max: 60,
  },
  advanced: {
    useSecureCookies: env.NODE_ENV === "production",
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    },
  },
});

export type AuthInstance = typeof auth;
