import "server-only";
import crypto from "node:crypto";

export function generateTempPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const pick = (pool: string, count: number) =>
    Array.from(
      { length: count },
      () => pool[crypto.randomInt(pool.length)],
    ).join("");
  return `${pick(upper, 3)}${pick(lower, 4)}@${pick(digits, 4)}`;
}
