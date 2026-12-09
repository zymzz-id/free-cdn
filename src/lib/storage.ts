import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectsCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getEnv, isR2Configured } from "./env";
import { ApiError } from "./api-error";

let cachedClient: S3Client | null | undefined;

/** R2 endpoint for an account id. */
export function r2Endpoint(accountId: string): string {
  return `https://${accountId}.r2.cloudflarestorage.com`;
}

/**
 * Lazily build the S3 client for R2, or null when R2 env is incomplete.
 * Never throws for missing config — callers check `isStorageConfigured()`.
 */
export function getS3Client(): S3Client | null {
  if (cachedClient !== undefined) return cachedClient;
  const env = getEnv();
  if (!isR2Configured(env)) {
    cachedClient = null;
    return null;
  }
  cachedClient = new S3Client({
    region: "auto",
    endpoint: r2Endpoint(env.R2_ACCOUNT_ID as string),
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID as string,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY as string,
    },
    forcePathStyle: false,
  });
  return cachedClient;
}

export function isStorageConfigured(): boolean {
  return getS3Client() !== null;
}

function requireClient(): S3Client {
  const client = getS3Client();
  if (!client) {
    throw new ApiError(503, "storage_not_configured", "Object storage (R2) is not configured");
  }
  return client;
}

function requireBucket(): string {
  const bucket = getEnv().R2_BUCKET;
  if (!bucket) {
    throw new ApiError(503, "storage_not_configured", "Object storage (R2) is not configured");
  }
  return bucket;
}

export interface PresignPutInput {
  key: string;
  mimeType: string;
  size: number;
  /** Signed URL lifetime in seconds (default 3600). */
  expiresIn?: number;
}

export interface PresignPutResult {
  url: string;
  key: string;
}

/**
 * Presign a PUT upload to R2. Throws ApiError 503 when storage is not
 * configured. The client uploads the bytes directly to this URL.
 */
export async function presignPut(input: PresignPutInput): Promise<PresignPutResult> {
  const client = requireClient();
  const command = new PutObjectCommand({
    Bucket: requireBucket(),
    Key: input.key,
    ContentType: input.mimeType,
    ContentLength: input.size,
  });
  const url = await getSignedUrl(client, command, {
    expiresIn: input.expiresIn ?? 3600,
  });
  return { url, key: input.key };
}

export interface HeadObjectResult {
  size: number;
  mimeType: string | undefined;
  etag: string | undefined;
  lastModified: Date | undefined;
}

/** HEAD an object; returns null when the key does not exist. */
export async function headObject(key: string): Promise<HeadObjectResult | null> {
  const client = requireClient();
  try {
    const res = await client.send(
      new HeadObjectCommand({ Bucket: requireBucket(), Key: key }),
    );
    return {
      size: res.ContentLength ?? 0,
      mimeType: res.ContentType,
      etag: res.ETag,
      lastModified: res.LastModified,
    };
  } catch (err) {
    if (isNotFoundError(err)) return null;
    throw err;
  }
}

/** Download a whole object into memory (suitable for transform/cache). */
export async function getObjectBuffer(key: string): Promise<Buffer> {
  const client = requireClient();
  const res = await client.send(
    new GetObjectCommand({ Bucket: requireBucket(), Key: key }),
  );
  const body = res.Body;
  if (!body) throw new ApiError(404, "not_found", `Object not found: ${key}`);
  if (body instanceof Uint8Array) return Buffer.from(body);
  // Streaming body (Node Readable / web ReadableStream)
  const chunks: Uint8Array[] = [];
  const stream = body as AsyncIterable<Uint8Array>;
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Stream an object back to the caller (CDN range/large-file path).
 * Returns the raw SDK body (a web ReadableStream in Next.js runtime).
 */
export async function getObjectStream(key: string): Promise<{
  body: unknown;
  mimeType: string | undefined;
  size: number | undefined;
}> {
  const client = requireClient();
  const res = await client.send(
    new GetObjectCommand({ Bucket: requireBucket(), Key: key }),
  );
  return { body: res.Body, mimeType: res.ContentType, size: res.ContentLength };
}

/** Delete up to 1000 keys in one call; returns the keys actually deleted. */
export async function deleteObjects(keys: string[]): Promise<string[]> {
  if (keys.length === 0) return [];
  const client = requireClient();
  const res = await client.send(
    new DeleteObjectsCommand({
      Bucket: requireBucket(),
      Delete: { Objects: keys.map((Key) => ({ Key })) },
    }),
  );
  return (res.Deleted ?? []).map((d) => d.Key ?? "").filter(Boolean);
}

function isNotFoundError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const rec = err as Record<string, unknown>;
  return rec["name"] === "NotFound" || rec["$metadata"] !== undefined &&
    typeof rec["$metadata"] === "object" &&
    rec["$metadata"] !== null &&
    (rec["$metadata"] as Record<string, unknown>)["httpStatusCode"] === 404;
}
