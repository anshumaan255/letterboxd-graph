// Step 1a: look at what a Letterboxd RSS feed REALLY contains.
//
// Run:  npm run inspect-rss -- <letterboxd-username>
//
// This script does not build anything yet. It fetches one member's feed,
// prints what it finds, and saves the raw XML so we can read it ourselves.
// We do this first because the rest of the app depends on which fields exist.

import { mkdir, writeFile } from "node:fs/promises";
import { XMLParser } from "fast-xml-parser";

// 1. Read the username from the command line.
//    process.argv is [node, script, ...your arguments], so ours is at index 2.
const username = process.argv[2];
if (!username) {
  console.error("Usage: npm run inspect-rss -- <letterboxd-username>");
  process.exit(1);
}

// 2. Fetch the feed. One request, no retries, no parallel calls: gentle on Letterboxd.
const url = `https://letterboxd.com/${username}/rss/`;
console.log(`Fetching ${url}`);

const response = await fetch(url, {
  headers: { "User-Agent": "letterboxd-graph (personal learning project)" },
});

console.log(`HTTP status: ${response.status} ${response.statusText}`);
if (!response.ok) {
  // 404 = no such member. 403 = probably blocked by Cloudflare.
  console.error("Could not fetch the feed. Stopping.");
  process.exit(1);
}

const xml = await response.text();

// 3. Save the raw XML so we can open it and compare with what the parser says.
await mkdir("data", { recursive: true });
const rawPath = `data/${username}-rss.xml`;
await writeFile(rawPath, xml, "utf8");
console.log(`Saved raw feed to ${rawPath} (${xml.length} characters)`);

// 4. Turn the XML text into a JavaScript object.
//    isArray makes sure "item" is always a list, even if the feed has only one entry.
const parser = new XMLParser({
  ignoreAttributes: false,
  isArray: (tagName) => tagName === "item",
});
const feed = parser.parse(xml);
const items: Record<string, unknown>[] = feed?.rss?.channel?.item ?? [];

console.log(`\nItems in feed: ${items.length}`);
if (items.length === 0) {
  console.log("No items. The diary may be empty or the feed shape is not what we expected.");
  process.exit(0);
}

// 5. Count how often each field appears across all items.
//    A field present in every item is reliable; one present in only some needs handling.
const fieldCounts = new Map<string, number>();
for (const item of items) {
  for (const field of Object.keys(item)) {
    fieldCounts.set(field, (fieldCounts.get(field) ?? 0) + 1);
  }
}

console.log("\nFields found (how many items have each):");
for (const [field, count] of [...fieldCounts].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${field.padEnd(28)} ${count}/${items.length}`);
}

// 6. Print the newest item in full so we can see real values.
console.log("\nFirst item, as parsed:");
console.log(JSON.stringify(items[0], null, 2));
