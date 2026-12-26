import { randomBytes, randomUUID } from "node:crypto";

export function randomSecret(prefix: string, bytes = 32): string {
  return `${prefix}${randomBytes(bytes).toString("base64url")}`;
}

export function newRequestId(): string {
  return randomUUID();
}
