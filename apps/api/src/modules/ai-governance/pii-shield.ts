export type PiiEntityType = 'CNIC' | 'PHONE' | 'IBAN' | 'CARD' | 'NAME';

export type PiiTokenMap = Record<string, string>;

export interface PiiMaskOptions {
  knownNames?: readonly string[];
  detectHonorificNames?: boolean;
}

export interface PiiMaskTextResult {
  maskedText: string;
  tokenMap: PiiTokenMap;
}

export interface PiiMaskObjectResult<T> {
  maskedValue: T;
  tokenMap: PiiTokenMap;
}

const PK_IBAN_RE = /\bPK\d{2}[A-Z0-9]{4}\d{16}\b/gi;
const CNIC_RE = /\b\d{5}-\d{7}-\d\b/g;
const PK_PHONE_RE = /(?<![A-Za-z0-9_])(?:\+92|0092|0)3\d{2}[-\s]?\d{7}(?!\d)/g;
const CARD_CANDIDATE_RE = /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g;
const HONORIFIC_NAME_RE = /\b(?:Mr|Mrs|Ms|Miss|Dr)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,3}\b/g;

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isValidLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) {
    return false;
  }
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    const ch = digits.charAt(i);
    const digit = Number(ch);
    if (!Number.isInteger(digit)) {
      return false;
    }
    let add = digit;
    if (shouldDouble) {
      add *= 2;
      if (add > 9) {
        add -= 9;
      }
    }
    sum += add;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

class TokenSession {
  private readonly valueToToken = new Map<string, string>();
  private readonly counters: Record<PiiEntityType, number> = {
    CNIC: 0,
    PHONE: 0,
    IBAN: 0,
    CARD: 0,
    NAME: 0,
  };
  public readonly tokenMap: PiiTokenMap = {};

  public tokenize(type: PiiEntityType, original: string): string {
    const existing = this.valueToToken.get(original);
    if (existing !== undefined) {
      return existing;
    }
    this.counters[type] += 1;
    const token = `<<PII_${type}_${this.counters[type]}>>`;
    this.valueToToken.set(original, token);
    this.tokenMap[token] = original;
    return token;
  }
}

/**
 * Reversible PII tokenizer for CNIC, Pakistani phone numbers, Pakistani IBANs,
 * Luhn-verified card numbers, and person names (`FR-4.9`, `SE-05`).
 */
export class PIIShield {
  public maskText(text: string, options: PiiMaskOptions = {}): PiiMaskTextResult {
    const session = new TokenSession();
    const maskedText = this.maskWithSession(text, session, options);
    return {
      maskedText,
      tokenMap: { ...session.tokenMap },
    };
  }

  public unmaskText(maskedText: string, tokenMap: Readonly<PiiTokenMap>): string {
    const tokens = Object.keys(tokenMap).sort((a, b) => b.length - a.length);
    let result = maskedText;
    for (const token of tokens) {
      const original = tokenMap[token];
      if (original !== undefined && result.includes(token)) {
        result = result.split(token).join(original);
      }
    }
    return result;
  }

  public maskObject<T>(value: T, options: PiiMaskOptions = {}): PiiMaskObjectResult<T> {
    const session = new TokenSession();
    const maskedValue = this.transformObject(value, (str) =>
      this.maskWithSession(str, session, options),
    );
    return {
      maskedValue,
      tokenMap: { ...session.tokenMap },
    };
  }

  public unmaskObject<T>(value: T, tokenMap: Readonly<PiiTokenMap>): T {
    return this.transformObject(value, (str) => this.unmaskText(str, tokenMap));
  }

  private transformObject<T>(value: T, mapString: (str: string) => string): T {
    if (typeof value === 'string') {
      return mapString(value) as T;
    }
    if (value === null || value === undefined || typeof value !== 'object') {
      return value;
    }
    if (value instanceof Date) {
      return value;
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.transformObject(item, mapString)) as T;
    }
    const out: Record<string, unknown> = {};
    for (const [key, prop] of Object.entries(value as Record<string, unknown>)) {
      out[key] = this.transformObject(prop, mapString);
    }
    return out as T;
  }

  private maskWithSession(text: string, session: TokenSession, options: PiiMaskOptions): string {
    let out = text;

    // 1. Pakistani IBAN (run before card digits so embedded digits are not partially tokenized)
    out = out.replace(PK_IBAN_RE, (match) => session.tokenize('IBAN', match));

    // 2. Pakistani CNIC (XXXXX-XXXXXXX-X)
    out = out.replace(CNIC_RE, (match) => session.tokenize('CNIC', match));

    // 3. Pakistani Mobile Numbers (+92 / 0092 / 03xx-xxxxxxx)
    out = out.replace(PK_PHONE_RE, (match) => session.tokenize('PHONE', match));

    // 4. Luhn-valid payment card numbers (13-19 digits)
    out = out.replace(CARD_CANDIDATE_RE, (match) => {
      const digits = match.replace(/\D/g, '');
      if (!isValidLuhn(digits)) {
        return match;
      }
      return session.tokenize('CARD', match);
    });

    // 5. Known person names (longest-first to match full names before partial tokens)
    const names = (options.knownNames ?? [])
      .map((name) => name.trim())
      .filter((name) => name.length >= 2)
      .sort((a, b) => b.length - a.length);

    for (const name of names) {
      const nameRe = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`, 'gi');
      out = out.replace(nameRe, (match) => session.tokenize('NAME', match));
    }

    // 6. Optional title-prefixed person names (e.g., Mr. Tariq Mahmood)
    if (options.detectHonorificNames ?? true) {
      out = out.replace(HONORIFIC_NAME_RE, (match) => session.tokenize('NAME', match));
    }

    return out;
  }
}
