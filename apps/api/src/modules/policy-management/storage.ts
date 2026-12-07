import crypto from 'node:crypto';
import { ServiceUnavailableError } from '../../shared/errors/app-error.js';

export interface PutObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
}

export interface ObjectStoragePort {
  putObject(input: PutObjectInput): Promise<void>;
  getObject(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
}

export interface MinioS3StorageOptions {
  endpoint: string;
  accessKey: string;
  secretKey: string;
  bucket: string;
  region?: string;
  fetchImpl?: typeof fetch;
}

function sha256HexBytes(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeS3Key(key: string): string {
  return key
    .replace(/^\/+/, '')
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/**
 * Lightweight AWS SigV4 S3/MinIO HTTP storage client using Node built-in `crypto` and `fetch`.
 */
export class MinioS3Storage implements ObjectStoragePort {
  private readonly endpointUrl: URL;
  private readonly region: string;
  private readonly fetchImpl: typeof fetch;
  private bucketEnsured = false;

  constructor(private readonly options: MinioS3StorageOptions) {
    this.endpointUrl = new URL(options.endpoint.replace(/\/+$/, ''));
    this.region = options.region ?? 'us-east-1';
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  public async ensureBucket(): Promise<void> {
    if (this.bucketEnsured) {
      return;
    }

    const headRes = await this.signedRequest('HEAD', `/${this.options.bucket}`, Buffer.alloc(0));
    if (headRes.status === 200) {
      this.bucketEnsured = true;
      return;
    }
    if (headRes.status === 404) {
      const createRes = await this.signedRequest('PUT', `/${this.options.bucket}`, Buffer.alloc(0));
      if (!createRes.ok && createRes.status !== 409) {
        throw new ServiceUnavailableError(
          `Failed to initialize MinIO bucket (status ${createRes.status})`,
          'STORAGE_UNAVAILABLE',
        );
      }
      this.bucketEnsured = true;
      return;
    }

    throw new ServiceUnavailableError(
      `Failed to verify MinIO bucket (status ${headRes.status})`,
      'STORAGE_UNAVAILABLE',
    );
  }

  public async putObject(input: PutObjectInput): Promise<void> {
    await this.ensureBucket();
    const path = `/${this.options.bucket}/${encodeS3Key(input.key)}`;
    const res = await this.signedRequest('PUT', path, input.body, {
      'content-type': input.contentType,
    });
    if (!res.ok) {
      throw new ServiceUnavailableError(
        `Failed to upload object to MinIO (status ${res.status})`,
        'STORAGE_UPLOAD_FAILED',
      );
    }
  }

  public async getObject(key: string): Promise<Buffer> {
    const path = `/${this.options.bucket}/${encodeS3Key(key)}`;
    const res = await this.signedRequest('GET', path, Buffer.alloc(0));
    if (!res.ok) {
      throw new ServiceUnavailableError(
        `Failed to read object from MinIO (status ${res.status})`,
        'STORAGE_READ_FAILED',
      );
    }
    return Buffer.from(await res.arrayBuffer());
  }

  public async deleteObject(key: string): Promise<void> {
    const path = `/${this.options.bucket}/${encodeS3Key(key)}`;
    const res = await this.signedRequest('DELETE', path, Buffer.alloc(0));
    if (!res.ok && res.status !== 404) {
      throw new ServiceUnavailableError(
        `Failed to delete object from MinIO (status ${res.status})`,
        'STORAGE_DELETE_FAILED',
      );
    }
  }

  private async signedRequest(
    method: 'HEAD' | 'GET' | 'PUT' | 'DELETE',
    path: string,
    body: Buffer,
    extraHeaders: Record<string, string> = {},
  ): Promise<Response> {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256HexBytes(body);
    const host = this.endpointUrl.host;

    const headers: Record<string, string> = {
      host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      ...extraHeaders,
    };

    const sortedKeys = Object.keys(headers).sort();
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]!.trim()}\n`).join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [method, path, '', canonicalHeaders, signedHeaders, payloadHash].join(
      '\n',
    );

    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256HexBytes(canonicalRequest),
    ].join('\n');

    const kDate = hmacSha256(`AWS4${this.options.secretKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto
      .createHmac('sha256', kSigning)
      .update(stringToSign, 'utf8')
      .digest('hex');

    const authorization =
      `AWS4-HMAC-SHA256 Credential=${this.options.accessKey}/${credentialScope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const targetUrl = `${this.endpointUrl.origin}${path}`;
    try {
      return await this.fetchImpl(targetUrl, {
        method,
        headers: {
          ...headers,
          authorization,
        },
        body: method === 'PUT' ? new Uint8Array(body) : undefined,
      });
    } catch {
      throw new ServiceUnavailableError(
        'MinIO object storage is unreachable',
        'STORAGE_UNREACHABLE',
      );
    }
  }
}

/**
 * In-memory object storage implementation for unit and HTTP tests without MinIO.
 */
export class InMemoryObjectStorage implements ObjectStoragePort {
  private readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  public async putObject(input: PutObjectInput): Promise<void> {
    this.objects.set(input.key, {
      body: Buffer.from(input.body),
      contentType: input.contentType,
    });
  }

  public async getObject(key: string): Promise<Buffer> {
    const entry = this.objects.get(key);
    if (!entry) {
      throw new ServiceUnavailableError(`Object not found: ${key}`, 'STORAGE_READ_FAILED');
    }
    return Buffer.from(entry.body);
  }

  public async deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
  }

  public hasObject(key: string): boolean {
    return this.objects.has(key);
  }
}
