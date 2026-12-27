import { createHash, createHmac, randomBytes } from "node:crypto";

/** The six-digit codes that authenticator apps show (RFC 6238): an HMAC of the current half minute. */
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP = 30_000;
export const newSecret = () => Array.from(randomBytes(32), (b) => LETTERS[b & 31]).join("");

function bytes(secret: string) {
  const bits = [...secret].map((c) => LETTERS.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

export function codeAt(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", bytes(secret)).update(counter).digest();
  const at = mac.at(-1)! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Which half minute this code belongs to, or null. One either side counts too, because phone clocks drift. */
export function stepOf(secret: string, code: string, now = Date.now()) {
  const step = Math.floor(now / STEP);
  return [step, step - 1, step + 1].find((s) => codeAt(secret, s) === code) ?? null;
}

/** For the day the phone is lost. Shown once, stored as hashes, and each works once. */
export const newRecoveryCodes = () =>
  Array.from({ length: 8 }, () =>
    randomBytes(5)
      .toString("hex")
      .replace(/^(.{5})/, "$1-"),
  );
export const recoveryHash = (code: string) =>
  createHash("sha256")
    .update(code.toLowerCase().replace(/[^0-9a-f]/g, ""))
    .digest("hex");
