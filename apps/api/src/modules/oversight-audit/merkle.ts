import crypto from 'node:crypto';

export const LEDGER_CHECKPOINT_INTERVAL = 1000;

const CNIC_RE = /\b\d{5}-\d{7}-\d\b/g;
const PK_PHONE_RE = /(?:\+92|0)3\d{2}[-\s]?\d{7}\b/g;
const PK_IBAN_RE = /\bPK\d{2}[A-Z0-9]{4}\d{16}\b/gi;
const CARD_CANDIDATE_RE = /\b(?:\d[ -]*?){13,19}\b/g;
const SENSITIVE_KEY_RE =
  /^(?:password|passwordHash|secret|apiKey|api_key|authorization|accessToken|refreshToken|jwt|cnic|iban|phone|cardNumber)$/i;

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function isValidLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) {
    return false;
  }
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    const ch = digits.charAt(i);
    let digit = Number(ch);
    if (!Number.isInteger(digit)) {
      return false;
    }
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function redactStringValue(input: string): string {
  let out = input
    .replace(CNIC_RE, '[REDACTED_CNIC]')
    .replace(PK_IBAN_RE, '[REDACTED_IBAN]')
    .replace(PK_PHONE_RE, '[REDACTED_PHONE]');

  out = out.replace(CARD_CANDIDATE_RE, (match) => {
    const digits = match.replace(/\D/g, '');
    return isValidLuhn(digits) ? '[REDACTED_CARD]' : match;
  });

  return out;
}

function redactUnknown(value: unknown, depth = 0): unknown {
  if (depth > 20) {
    return '[REDACTED_DEPTH]';
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return redactStringValue(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactUnknown(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val === undefined) {
        continue;
      }
      if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactUnknown(val, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Redacts PII and secrets before storing or hashing a ledger entry payload (`SE-05`, `SE-07`).
 */
export function redactLedgerPayload(payload: Record<string, unknown>): Record<string, unknown> {
  return redactUnknown(payload) as Record<string, unknown>;
}

function normalizeForCanonicalJson(value: unknown): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    return Object.is(value, -0) ? 0 : value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : normalizeForCanonicalJson(item)));
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    const out: Record<string, unknown> = {};
    for (const key of sortedKeys) {
      const prop = record[key];
      if (prop !== undefined) {
        out[key] = normalizeForCanonicalJson(prop);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Produces deterministic key-sorted JSON so PostgreSQL `jsonb` round-trips hash identically.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalizeForCanonicalJson(value));
}

export function computeGenesisPrevHash(tenantId: string): string {
  return sha256Hex(`GENESIS${tenantId}`);
}

export function computeLedgerEntryHash(params: {
  prevHash: string;
  tenantId: string;
  seq: number;
  eventType: string;
  payloadHash: string;
  timestampUtc: string;
}): string {
  return sha256Hex(
    `${params.prevHash}${params.tenantId}${params.seq}${params.eventType}${params.payloadHash}${params.timestampUtc}`,
  );
}

/**
 * Computes a binary SHA-256 Merkle root over an ordered non-empty list of 64-char hex entry hashes.
 */
export function computeMerkleRoot(hashes: readonly string[]): string {
  if (hashes.length === 0) {
    throw new Error('Cannot compute Merkle root of an empty hash list');
  }

  let level = [...hashes];
  while (level.length > 1) {
    const nextLevel: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i]!;
      const right = level[i + 1] ?? left;
      nextLevel.push(sha256Hex(`${left}${right}`));
    }
    level = nextLevel;
  }
  return level[0]!;
}
