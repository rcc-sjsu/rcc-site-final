import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { sql } from 'drizzle-orm';
import { officerDatabase } from './db';

export const LISTING_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'] as const;

type DetectedImage = { mime: (typeof ALLOWED_IMAGE_MIME_TYPES)[number]; extension: 'png' | 'jpg' | 'webp' | 'avif' };

export function detectImageType(bytes: Uint8Array): DetectedImage | null {
  if (bytes.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png', extension: 'png' };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', extension: 'jpg' };
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: 'image/webp', extension: 'webp' };
  }

  // AVIF: ....ftypavif / ....ftypavis / ....ftypmif1
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') {
      return { mime: 'image/avif', extension: 'avif' };
    }
  }

  return null;
}

/** An upload failure whose message and HTTP status are safe to return. */
export class ListingImageError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = 'ListingImageError';
  }
}

type UploadKind = 'event' | 'opportunity' | 'ambassador';

type StorageConfig = { url: string; serviceRoleKey: string; bucket: string };

export function parseStorageConfig(env: Record<string, string | undefined>): StorageConfig | null {
  const rawUrl = (env.RCC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL)?.trim();
  const serviceRoleKey = env.RCC_SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = env.RCC_SUPABASE_STORAGE_BUCKET?.trim() || 'listing-images';
  if (!rawUrl || !serviceRoleKey || !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(bucket)) return null;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  // The service role key is sent to this origin; never send it in cleartext
  // or to a URL with embedded credentials, a path, or a query string.
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) return null;
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') return null;
  return { url: parsed.origin, serviceRoleKey, bucket };
}

function storageConfig() {
  return parseStorageConfig(process.env);
}

export function isSupabaseUploadConfigured() {
  return Boolean(storageConfig());
}

function storageClient(config: StorageConfig) {
  return createClient(config.url, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * The bucket path of an image this app uploaded, or null for anything else
 * (seeded paths, other buckets, other projects, or hand-edited URLs).
 */
export function listingImageStoragePath(url: string, config: Pick<StorageConfig, 'url' | 'bucket'>) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const prefix = `/storage/v1/object/public/${config.bucket}/`;
  if (
    parsed.origin !== new URL(config.url).origin ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    !parsed.pathname.startsWith(prefix)
  ) {
    return null;
  }
  const path = parsed.pathname.slice(prefix.length);
  return /^(?:event|opportunity|ambassador)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|webp|avif)$/.test(
    path
  )
    ? path
    : null;
}

export async function uploadListingImage(kind: UploadKind, file: File): Promise<string> {
  const config = storageConfig();
  if (!config) throw new ListingImageError('Image uploads are not configured yet.', 503);

  if (file.size === 0 || file.size > LISTING_IMAGE_MAX_BYTES) {
    throw new ListingImageError('Choose an image that is 5 MB or smaller.', 413);
  }

  const buffer = new Uint8Array(await file.arrayBuffer());
  const detected = detectImageType(buffer);
  if (!detected) {
    throw new ListingImageError('Upload a PNG, JPEG, WebP, or AVIF image.', 415);
  }

  const path = `${kind}/${randomUUID()}.${detected.extension}`;
  const supabase = storageClient(config);

  const { error } = await supabase.storage.from(config.bucket).upload(path, buffer, {
    contentType: detected.mime,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) {
    console.error('Officer listing image upload failed.');
    throw new ListingImageError('Unable to upload the image right now. Try again in a moment.', 502);
  }

  const { data } = supabase.storage.from(config.bucket).getPublicUrl(path);
  return data.publicUrl;
}

type ImageDiscardResult = 'kept' | 'deleted' | 'unavailable' | 'failed';

export async function discardListingImage(url: string, includeAmbassadors = false): Promise<ImageDiscardResult> {
  const config = storageConfig();
  if (!config) return 'unavailable';
  const path = listingImageStoragePath(url, config);
  if (!path || (!includeAmbassadors && path.startsWith('ambassador/'))) return 'unavailable';

  try {
    const objectId = path.slice(path.indexOf('/') + 1, path.lastIndexOf('.'));
    const canDelete = await officerDatabase().transaction(
      async (tx) => {
        // Serialize against both save triggers, including previously unseen UUIDs.
        await tx.execute(sql`
        insert into public.rcc_officer_image_guards as guard (object_id) values (${objectId})
        on conflict (object_id) do update set discarded = guard.discarded
      `);
        // Read in a separate statement after any competing save has committed.
        const { rows } = await tx.execute<{ used: boolean }>(sql`
        select exists (
          select 1 from public.rcc_listings where public.rcc_officer_image_id(image_url) = ${objectId}
          union all
          select 1 from public.ambassadors where public.rcc_officer_image_id(headshot_url) = ${objectId}
        ) as used
      `);
        if (rows[0]?.used !== false) return false;
        await tx.execute(sql`
        update public.rcc_officer_image_guards set discarded = true where object_id = ${objectId}
      `);
        return true;
      },
      { isolationLevel: 'read committed' }
    );
    if (!canDelete) return 'kept';
  } catch {
    console.error('Officer image reference check failed.');
    return 'unavailable';
  }

  // The marker is committed before storage is touched. A retry can repeat
  // the storage removal and saves are already barred from using this UUID.
  try {
    const { error } = await storageClient(config).storage.from(config.bucket).remove([path]);
    if (!error) return 'deleted';
  } catch {
    // Storage errors can include request details.
  }
  console.error('Officer listing image cleanup failed.');
  return 'failed';
}

/** Best-effort cleanup for images released after a save or removal. */
export async function deleteListingImage(url: string, includeAmbassadors = false): Promise<boolean> {
  return (await discardListingImage(url, includeAmbassadors)) === 'deleted';
}

/** Whether a URL points at an object this app uploaded to the configured bucket. */
export function isUploadedListingImage(url: string) {
  const config = storageConfig();
  return Boolean(config && listingImageStoragePath(url, config));
}
