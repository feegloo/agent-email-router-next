import { afterEach, expect, it, vi } from "vitest";
const sendMail = vi.hoisted(() => vi.fn().mockResolvedValue({}));
const reserveEmailQuota = vi.hoisted(() => vi.fn().mockResolvedValue(true));
vi.mock("@/lib/email-quota", () => ({ reserveEmailQuota }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); sendMail.mockClear(); reserveEmailQuota.mockReset().mockResolvedValue(true); });
it("sends local messages through MailHog without authentication", async () => {
  vi.stubEnv("K_SERVICE", "");
  const { sendEmail } = await import("./email");
  await sendEmail({ to: "help@example.com", replyTo: "user@example.com", body: "Help" });
  expect(sendMail).toHaveBeenCalledOnce();
});
it("submits an explicitly authorized route address to SMTP in production", async () => {
  vi.stubEnv("K_SERVICE", "email-router");
  vi.stubEnv("SMTP_USER", "test");
  vi.stubEnv("SMTP_PASSWORD", "test");
  vi.stubEnv("SMTP_ALLOWED_RECIPIENTS", "department@company.example");
  const { sendEmail } = await import("./email");
  await sendEmail({ to: "department@company.example", replyTo: "user@example.com", body: "Help" });
  expect(reserveEmailQuota).toHaveBeenCalledWith(10);
  expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: "department@company.example", replyTo: "user@example.com" }));
});
it("blocks production delivery with missing SMTP credentials", async () => {
  vi.stubEnv("K_SERVICE", "email-router");
  vi.stubEnv("SMTP_USER", "");
  const { sendEmail } = await import("./email");
  await expect(sendEmail({ to: "allowed@example.com", replyTo: "user@example.com", body: "Help" })).rejects.toThrow("must be configured");
  expect(sendMail).not.toHaveBeenCalled();
});

it("blocks unapproved recipients without consuming delivery quota", async () => {
  vi.stubEnv("K_SERVICE", "email-router");
  vi.stubEnv("SMTP_USER", "owner@example.com");
  vi.stubEnv("SMTP_PASSWORD", "test");
  vi.stubEnv("SMTP_ALLOWED_RECIPIENTS", "owner@example.com");
  const { sendEmail } = await import("./email");
  await expect(sendEmail({ to: "other@example.com", replyTo: "user@example.com", body: "Help" })).rejects.toMatchObject({ code: "EDEMO_RECIPIENT" });
  expect(reserveEmailQuota).not.toHaveBeenCalled();
  expect(sendMail).not.toHaveBeenCalled();
});
it("blocks SMTP after the persistent quota is exhausted", async () => {
  vi.stubEnv("K_SERVICE", "email-router");
  vi.stubEnv("SMTP_USER", "owner@example.com");
  vi.stubEnv("SMTP_PASSWORD", "test");
  vi.stubEnv("SMTP_ALLOWED_RECIPIENTS", "owner@example.com");
  reserveEmailQuota.mockResolvedValueOnce(false);
  const { sendEmail } = await import("./email");
  await expect(sendEmail({ to: "owner@example.com", replyTo: "user@example.com", body: "Help" })).rejects.toMatchObject({ code: "EDEMO_QUOTA" });
  expect(sendMail).not.toHaveBeenCalled();
});
