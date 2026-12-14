// Usage: node scripts/hash-pin.mjs <PIN>
// Prints a value for KIOSK_PIN_HASH (format: saltHex:scryptHex).
import { randomBytes, scryptSync } from "node:crypto";

const pin = process.argv[2];
if (!pin) {
  console.error("Usage: node scripts/hash-pin.mjs <PIN>");
  process.exit(1);
}

const salt = randomBytes(16);
console.log(`${salt.toString("hex")}:${scryptSync(pin, salt, 32).toString("hex")}`);
