import { createInterface } from "node:readline";
import { mkdir, copyFile } from "node:fs/promises";
import { join } from "node:path";

// Simulate just the line protocol and file transfer, without loading any Sony library.
let index = 0;
for await (const command of createInterface({ input: process.stdin })) {
  if (command === "quit") break;
  if (command === "status") console.log("MMF status 50");
  if (command === "capture") {
    const folder = join(process.env.MMF_SONY_TRANSFER, String(++index));
    await mkdir(folder);
    await copyFile(process.argv[2], join(folder, "test.jpg"));
    console.log("MMF photo " + index);
  }
}
