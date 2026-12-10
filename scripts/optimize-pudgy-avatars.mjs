// Re-encodes the self-hosted Pudgy Penguin avatars (public "pudgy-avatars"
// bucket, ~300 KB PNGs each) into 256px WebP copies under v2/, cached for a
// year. lib/penguins.ts serves the v2 copies; the originals are left in place.
//
// Idempotent: re-running overwrites the v2 copies with the same output.
// Usage: node scripts/optimize-pudgy-avatars.mjs
import dotenv from "dotenv";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

dotenv.config({ path: path.join(process.cwd(), ".env.local") });

const BUCKET = "pudgy-avatars";
const OUT_DIR = "v2";
const SIZE_PX = 256;
const WEBP_QUALITY = 80;
const ONE_YEAR_SECONDS = "31536000";
const CONCURRENCY = 4;
const MAX_ATTEMPTS = 4;
const RETRY_DELAY_MS = 1500;

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}
const supabase = createClient(url, key);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function listOriginalIds() {
  const { data, error } = await supabase.storage.from(BUCKET).list("", { limit: 1000 });
  if (error) throw new Error(`Couldn't list bucket: ${error.message}`);
  return data
    .map((f) => /^(\d+)\.png$/.exec(f.name)?.[1])
    .filter(Boolean)
    .map(Number)
    .sort((a, b) => a - b);
}

async function convertOne(id) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const { data, error } = await supabase.storage.from(BUCKET).download(`${id}.png`);
      if (error) throw new Error(`download: ${error.message}`);
      const original = Buffer.from(await data.arrayBuffer());
      const webp = await sharp(original).resize(SIZE_PX, SIZE_PX, { fit: "cover" }).webp({ quality: WEBP_QUALITY }).toBuffer();
      const { error: upErr } = await supabase.storage.from(BUCKET).upload(`${OUT_DIR}/${id}.webp`, webp, {
        contentType: "image/webp",
        cacheControl: ONE_YEAR_SECONDS,
        upsert: true,
      });
      if (upErr) throw new Error(`upload: ${upErr.message}`);
      return { id, ok: true, before: original.length, after: webp.length };
    } catch (err) {
      if (attempt === MAX_ATTEMPTS) return { id, ok: false, error: String(err) };
      await sleep(RETRY_DELAY_MS);
    }
  }
}

async function main() {
  const ids = await listOriginalIds();
  console.log(`Converting ${ids.length} avatars → ${OUT_DIR}/{id}.webp (${SIZE_PX}px)...`);

  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < ids.length) results.push(await convertOne(ids[next++]));
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const ok = results.filter((r) => r.ok);
  const failed = results.filter((r) => !r.ok);
  const before = ok.reduce((n, r) => n + r.before, 0);
  const after = ok.reduce((n, r) => n + r.after, 0);
  console.log(`Done: ${ok.length} ok, ${failed.length} failed`);
  if (ok.length) {
    console.log(`Size: ${(before / 1e6).toFixed(1)} MB → ${(after / 1e6).toFixed(2)} MB (${(100 - (after / before) * 100).toFixed(1)}% smaller)`);
  }
  if (failed.length) {
    console.error("Failures:", failed);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
