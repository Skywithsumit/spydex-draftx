// Read-only negative check for profile-photo Storage (Supabase mode).
// Verifies, WITHOUT creating anything, that the `avatars` bucket does not
// exist live yet — so the upload UI's honest "storage isn't set up" error
// is the correct behaviour until migration 0015 is run live.
// Usage: node scripts/check-avatar-storage.mjs   (reads .env.local, never writes it)
import fs from "node:fs";

const env = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8").split("\n")
    .map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1)]; }),
);
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !key || url.includes("placeholder")) {
  console.log("SKIP: no real Supabase config in .env.local");
  process.exit(0);
}
const res = await fetch(`${url}/storage/v1/bucket/avatars`, {
  headers: { apikey: key, Authorization: `Bearer ${key}` },
});
const text = await res.text();
console.log(`GET /storage/v1/bucket/avatars -> HTTP ${res.status}`);
console.log(`body: ${text.slice(0, 300)}`);
if (res.status === 404 || /bucket not found/i.test(text)) {
  console.log("RESULT: bucket 'avatars' does NOT exist live — upload must show the honest 'not configured' error (migration 0015 not run yet).");
  process.exit(0);
}
if (res.status === 200) {
  console.log("RESULT: bucket 'avatars' EXISTS live — uploads should work once 0015's policies are in place; verify the UI against the live site.");
  process.exit(0);
}
console.log(`RESULT: unexpected status ${res.status} — re-check manually.`);
process.exit(1);
