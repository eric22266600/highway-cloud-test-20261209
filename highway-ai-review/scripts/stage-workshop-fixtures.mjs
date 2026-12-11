import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { unzipSync } from "fflate";

const entries = unzipSync(await fs.readFile("public/workshop-demo-files.zip"));
const manifest = JSON.parse(await fs.readFile("src/lib/workshop-files.json", "utf8"));
const directory = ".open-next/assets/workshop-fixtures";
await fs.mkdir(directory, { recursive: true });
for (const [name, digest] of Object.entries(manifest)) {
  assert.ok(entries[name], name);
  assert.equal(createHash("sha256").update(entries[name]).digest("hex"), digest, name);
  await fs.writeFile(directory + "/" + digest + ".pdf", entries[name]);
}
await fs.copyFile("public/workshop-demo-files.zip", ".open-next/assets/workshop-demo-files.zip");
const reader = ".open-next/assets/workshop-pdf";
await fs.mkdir(reader, { recursive: true });
const dist = "node_modules/unpdf/dist";
for (const name of await fs.readdir(dist)) {
  if (name.startsWith("pdfjs") && name.endsWith(".mjs")) await fs.copyFile(dist + "/" + name, reader + "/" + name);
}
await fs.cp(dist + "/licenses", reader + "/licenses", { recursive: true });
console.log("Verified approved workshop files:", Object.keys(manifest).length);
