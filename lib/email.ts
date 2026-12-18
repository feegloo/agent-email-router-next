import nodemailer from "nodemailer";

import { config } from "@/lib/config";
import { reserveEmailQuota } from "@/lib/email-quota";

const transporter = nodemailer.createTransport({
  host: config.smtpHost,
  port: config.smtpPort,
  secure: config.smtpSecure,
  requireTLS: config.smtpRequireTls,
  auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPassword } : undefined,
  connectionTimeout: 15_000,
  socketTimeout: 30_000,
});

type SendEmailInput = {
  body: string;
  replyTo: string;
  to: string;
};

export async function sendEmail({ body, replyTo, to }: SendEmailInput): Promise<void> {
  if (process.env.K_SERVICE && (!config.smtpUser || !config.smtpPassword)) {
    throw new Error("Production SMTP credentials must be configured.");
  }
  if (process.env.K_SERVICE) {
    // The demo accepts editable routes from untrusted visitors. Never expose a public SMTP relay.
    const allowed = (process.env.SMTP_ALLOWED_RECIPIENTS ?? config.smtpUser ?? "")
      .split(",").map((address) => address.trim().toLowerCase()).filter(Boolean);
    if (!allowed.includes(to.trim().toLowerCase())) {
      throw Object.assign(new Error("Recipient is not enabled for real demo delivery."), { code: "EDEMO_RECIPIENT" });
    }
    const dailyLimit = Number(process.env.SMTP_DAILY_LIMIT ?? "10");
    if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 100) {
      throw new Error("Invalid SMTP_DAILY_LIMIT.");
    }
    if (!(await reserveEmailQuota(dailyLimit))) {
      throw Object.assign(new Error("Daily demo delivery limit reached."), { code: "EDEMO_QUOTA" });
    }
  }
  await transporter.sendMail({
    from: config.emailFrom,
    to,
    replyTo,
    subject: `New message from user '${replyTo}'`,
    text: body,
  });
}
