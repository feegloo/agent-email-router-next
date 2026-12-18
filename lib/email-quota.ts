import { cloudAccessToken } from "@/lib/cloud-auth";

/** An atomic daily reservation shared across Cloud Run revisions and restarts. */
export async function reserveEmailQuota(limit: number, now = new Date()): Promise<boolean> {
  const bucket = process.env.ROUTES_GCS_BUCKET;
  if (!bucket) throw new Error("ROUTES_GCS_BUCKET is required for public delivery.");
  const name = `email-quota-${now.toISOString().slice(0, 10)}.json`;
  const base = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${name}`;
  const headers = { Authorization: `Bearer ${await cloudAccessToken()}` };
  for (let attempt = 0; attempt < 5; attempt++) {
    const metadata = await fetch(base, { headers, cache: "no-store", signal: AbortSignal.timeout(10000) });
    let generation = "0";
    let count = 0;
    if (metadata.ok) {
      generation = ((await metadata.json()) as { generation: string }).generation;
      const response = await fetch(`${base}?alt=media&generation=${generation}`, { headers, cache: "no-store", signal: AbortSignal.timeout(10000) });
      if (response.status === 404) continue;
      if (!response.ok) throw new Error("Unable to read email quota.");
      const record = (await response.json()) as { count: number };
      if (!Number.isSafeInteger(record.count) || record.count < 0) throw new Error("Invalid email quota.");
      count = record.count;
    } else if (metadata.status !== 404) {
      throw new Error("Unable to check email quota.");
    }
    if (count >= limit) return false;
    const saved = await fetch(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${name}&ifGenerationMatch=${generation}`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ count: count + 1 }),
      signal: AbortSignal.timeout(10000),
    });
    if (saved.status === 412) continue;
    if (!saved.ok) throw new Error("Unable to reserve email quota.");
    return true;
  }
  throw new Error("Unable to reserve email quota after concurrent writes.");
}
