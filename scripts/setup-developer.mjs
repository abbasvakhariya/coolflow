import crypto from "node:crypto";
import fs from "node:fs/promises";
import readline from "node:readline";
import { createInterface as createPrompt } from "node:readline/promises";

const envPath = new URL("../.env", import.meta.url);
const prompt = createPrompt({ input: process.stdin, output: process.stdout });
const email = (await prompt.question("Developer email: ")).trim().toLowerCase();
prompt.close();

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("Enter a valid email address.");
  process.exit(1);
}
if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
  console.error("Run this command in an interactive terminal so the password can be entered privately.");
  process.exit(1);
}

readline.emitKeypressEvents(process.stdin);
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdout.write("New developer password (12+ characters, hidden): ");
const password = await new Promise(resolve => {
  let value = "";
  const onKey = (character, key) => {
    if (key?.ctrl && key.name === "c") {
      process.stdin.off("keypress", onKey);
      process.stdin.setRawMode(false);
      process.exit(130);
    }
    if (key?.name === "return" || key?.name === "enter") {
      process.stdin.off("keypress", onKey);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write("\n");
      resolve(value);
      return;
    }
    if (key?.name === "backspace") {
      value = value.slice(0, -1);
      return;
    }
    if (!key?.ctrl && character) value += character;
  };
  process.stdin.on("keypress", onKey);
});

if (password.length < 12) {
  console.error("Use a password with at least 12 characters. Run the setup command again.");
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString("hex");
const hash = crypto.scryptSync(password, salt, 64).toString("hex");
const values = { DEVELOPER_EMAIL: email, DEVELOPER_PASSWORD_HASH: `${salt}:${hash}` };
let contents = "";
try { contents = await fs.readFile(envPath, "utf8"); } catch { /* create the local env file if needed */ }
for (const [key, value] of Object.entries(values)) {
  const expression = new RegExp(`^${key}=.*$`, "m");
  if (expression.test(contents)) contents = contents.replace(expression, `${key}=${value}`);
  else contents += `${contents && !contents.endsWith("\n") ? "\n" : ""}${key}=${value}\n`;
}
await fs.writeFile(envPath, contents);
console.log("Developer email and password hash saved to the Git-ignored .env file. The password itself was not saved.");
