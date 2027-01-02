import * as nodeCrypto from "crypto";
import { sha256Hex } from "./sha256";
import { MonetraError, MonetraErrorCode } from "../errors/BaseError";

// package.json maps "crypto" to an empty module for browser bundles, so every
// member has to be checked before use.
const node: Partial<typeof nodeCrypto> = nodeCrypto;

/** Lets tests take the browser path inside Node.js. */
function nodeDisabled(): boolean {
  return (
    (globalThis as { __MONETRA_DISABLE_NODE_CRYPTO__?: boolean })
      .__MONETRA_DISABLE_NODE_CRYPTO__ === true
  );
}

/** SHA-256 as lowercase hex. Synchronous in every environment. */
export function sha256Sync(data: string): string {
  if (!nodeDisabled() && typeof node.createHash === "function") {
    return node.createHash("sha256").update(data).digest("hex");
  }
  return sha256Hex(data);
}

/**
 * SHA-256 as lowercase hex, using SubtleCrypto where Node.js crypto is missing.
 */
export function sha256(data: string): string | Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if ((nodeDisabled() || typeof node.createHash !== "function") && subtle) {
    return subtle
      .digest("SHA-256", new TextEncoder().encode(data))
      .then((buffer) =>
        Array.from(new Uint8Array(buffer), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join(""),
      );
  }
  return sha256Sync(data);
}

const HMAC_BLOCK_BYTES = 64;

function bytesFromHex(hex: string): Uint8Array {
  return Uint8Array.from({ length: hex.length / 2 }, (_, i) =>
    parseInt(hex.slice(i * 2, i * 2 + 2), 16),
  );
}

function keyedHash(
  block: Uint8Array,
  pad: number,
  message: Uint8Array,
): string {
  const input = new Uint8Array(HMAC_BLOCK_BYTES + message.length);
  input.set(block.map((byte) => byte ^ pad));
  input.set(message, HMAC_BLOCK_BYTES);
  return sha256Hex(input);
}

/** HMAC-SHA-256 (RFC 2104) as lowercase hex. Synchronous in every environment. */
export function hmacSha256Sync(key: Uint8Array, data: string): string {
  if (!nodeDisabled() && typeof node.createHmac === "function") {
    return node.createHmac("sha256", key).update(data).digest("hex");
  }
  const block = new Uint8Array(HMAC_BLOCK_BYTES);
  block.set(key.length > HMAC_BLOCK_BYTES ? bytesFromHex(sha256Hex(key)) : key);
  const inner = keyedHash(block, 0x36, new TextEncoder().encode(data));
  return keyedHash(block, 0x5c, bytesFromHex(inner));
}

/** Random version 4 UUID. */
export function randomId(): string {
  if (!nodeDisabled() && typeof node.randomUUID === "function") {
    return node.randomUUID();
  }

  const webCrypto = globalThis.crypto;
  if (typeof webCrypto?.randomUUID === "function") {
    return webCrypto.randomUUID();
  }
  if (typeof webCrypto?.getRandomValues === "function") {
    // randomUUID needs a secure context. getRandomValues does not.
    const bytes = webCrypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"));
    return [
      hex.slice(0, 4),
      hex.slice(4, 6),
      hex.slice(6, 8),
      hex.slice(8, 10),
      hex.slice(10),
    ]
      .map((part) => part.join(""))
      .join("-");
  }

  throw new MonetraError(
    "No source of secure random values is available",
    MonetraErrorCode.UNSUPPORTED_ENVIRONMENT,
  );
}
