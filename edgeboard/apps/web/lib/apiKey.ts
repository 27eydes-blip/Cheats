import { createHash, randomBytes } from "node:crypto";

/** API keys are shown once and stored only as a SHA-256 hash. */
export const newApiKey = (): string => `eb_${randomBytes(24).toString("base64url")}`;
export const hashApiKey = (key: string): string => createHash("sha256").update(key).digest("hex");
