// Creates the "password" block for one account in data/users.json.
// Usage:  node tools/hash-password.mjs        (the password is typed, not passed on the command line)
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

let muted = false;
const output = new Writable({ write(chunk, _enc, done) { if (!muted) process.stdout.write(chunk); done(); } });
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
process.stdout.write("Password (at least 10 characters, input hidden): ");
muted = true;
rl.question("", (password) => {
  rl.close();
  process.stdout.write("\n");
  if (password.length < 10) { console.error("Too short."); process.exit(1); }
  const iterations = 600000, salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  console.log(JSON.stringify({ password: { algorithm: "PBKDF2-SHA256", iterations, salt: salt.toString("base64"), hash: hash.toString("base64") } }, null, 2));
});
