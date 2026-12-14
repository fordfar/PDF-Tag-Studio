import { copyFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const destination = process.argv[2];
if (!destination) throw new Error("Pass a new directory for the public pilot assets.");
const root = new URL("../", import.meta.url);
const html = await readFile(new URL("index.html", root), "utf8");
if (!html.includes("<head>")) throw new Error("Could not configure the pilot page.");

await mkdir(destination);
const metadata = '<meta name="ai-pilot" content="same-origin"><meta name="robots" content="noindex, nofollow">';
await Promise.all([
  writeFile(resolve(destination, "index.html"), html.replace("<head>", "<head>" + metadata)),
  cp(new URL("images/", root), resolve(destination, "images"), { recursive:true }),
  copyFile(new URL("pdf.png", root), resolve(destination, "pdf.png")),
  copyFile(new URL("LICENSE", root), resolve(destination, "LICENSE"))
]);
