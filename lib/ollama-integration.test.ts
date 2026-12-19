import { expect, it } from "vitest";
import { selectForwardingRoute } from "@/lib/routing-agent";

const routes = [
  { id: "billing", email: "billing@example.com", rule: "Invoices and payments." },
  { id: "support", email: "support@example.com", rule: "Login and password problems." },
];

it.runIf(process.env.OLLAMA_INTEGRATION === "1").each([
  ["Please send my invoice.", "billing"],
  ["I cannot log in. Please reset my password.", "support"],
])("routes %s through Qwen without SMTP", async (message, expected) => {
  const route = await selectForwardingRoute(message, routes);
  expect(route.id).toBe(expected);
}, 360_000);
