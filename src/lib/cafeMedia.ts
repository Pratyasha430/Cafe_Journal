import type {AppUser} from './authTypes';
import {
  CAFE_MEDIA_BUCKET,
  handleDatabaseError,
  isOfflineError,
  isQuotaExceededError,
  isSupabaseConfigured,
  OperationType,
  supabase,
} from './supabase';
import type {
  CafeOwnerData,
  CafeProfileDoc,
  OwnerMenuItemDoc,
  OwnerPhotoCategory,
  OwnerPhotoDoc,
} from './types';

export const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
]);

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
const HTTPS_URL_PATTERN = /^https:\/\/.+$/;
const VALID_CATEGORIES: OwnerPhotoCategory[] = [
  'cover',
  'interior',
  'exterior',
  'food',
  'menu',
];

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128);
}

function isValidPlaceId(placeId: string): boolean {
  return placeId.length >= 1 && placeId.length <= 128 && ID_PATTERN.test(placeId);
}

function generateRecordId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return sanitizeId(`${prefix}_${rand}`);
}

function getSafeFileExtension(file: File): string {
  switch (file.type) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/avif':
      return 'avif';
    default:
      return 'jpg';
  }
}

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return 'Please choose a JPG, PNG, WebP, or AVIF image.';
  }
  if (file.size <= 0) {
    return 'That image file appears to be empty.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'Images must be 5 MB or smaller.';
  }
  return null;
}

function formatStorageError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();
  if (lower.includes('bucket not found')) {
    return 'Supabase Storage bucket "cafe-media" is not created yet. Run supabase/schema.sql in your Supabase SQL Editor.';
  }
  if (lower.includes('row-level security') || lower.includes('unauthorized') || lower.includes('permission')) {
    return 'Upload blocked by Supabase Storage policies. Make sure you are signed in with Clerk and supabase/schema.sql is applied.';
  }
  return 'Could not upload image right now. Please try again.';
}

function parseProfileRow(row: Record<string, unknown>): CafeProfileDoc | null {
  if (typeof row.owner_id !== 'string' || typeof row.place_id !== 'string') return null;
  return {
    placeId: row.place_id,
    ownerId: row.owner_id,
    displayName: typeof row.display_name === 'string' ? row.display_name : '',
    coverPhotoUrl: typeof row.cover_photo_url === 'string' ? row.cover_photo_url : '',
    coverPhotoId: typeof row.cover_photo_id === 'string' ? row.cover_photo_id : '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parsePhotoRow(row: Record<string, unknown>): OwnerPhotoDoc | null {
  if (
    typeof row.photo_id !== 'string' ||
    typeof row.place_id !== 'string' ||
    typeof row.owner_id !== 'string' ||
    typeof row.url !== 'string' ||
    !HTTPS_URL_PATTERN.test(row.url)
  ) {
    return null;
  }
  const category = VALID_CATEGORIES.includes(row.category as OwnerPhotoCategory)
    ? (row.category as OwnerPhotoCategory)
    : 'interior';
  return {
    photoId: row.photo_id,
    placeId: row.place_id,
    ownerId: row.owner_id,
    uploaderId: typeof row.uploader_id === 'string' ? row.uploader_id : row.owner_id,
    category,
    url: row.url,
    storagePath: typeof row.storage_path === 'string' ? row.storage_path : '',
    caption: typeof row.caption === 'string' ? row.caption : '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseMenuItemRow(row: Record<string, unknown>): OwnerMenuItemDoc | null {
  if (
    typeof row.item_id !== 'string' ||
    typeof row.place_id !== 'string' ||
    typeof row.owner_id !== 'string' ||
    typeof row.name !== 'string' ||
    typeof row.price !== 'string'
  ) {
    return null;
  }
  return {
    itemId: row.item_id,
    placeId: row.place_id,
    ownerId: row.owner_id,
    uploaderId: typeof row.uploader_id === 'string' ? row.uploader_id : row.owner_id,
    category: typeof row.category === 'string' && row.category ? row.category : 'Menu',
    name: row.name,
    price: row.price,
    description: typeof row.description === 'string' ? row.description : '',
    photoUrl: typeof row.photo_url === 'string' ? row.photo_url : '',
    storagePath: typeof row.storage_path === 'string' ? row.storage_path : '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const ownerProfileMemoryCache = new Map<string, {ts: number; doc: CafeProfileDoc | null}>();
const OWNER_PROFILE_TTL_MS = 10 * 60 * 1000;

export async function fetchOwnerCoversForPlaces(
  placeIds: string[],
  signal?: AbortSignal,
): Promise<Record<string, CafeProfileDoc>> {
  const validIds = Array.from(new Set(placeIds.filter(isValidPlaceId)));
  if (validIds.length === 0 || signal?.aborted) return {};
  if (!isSupabaseConfigured || !supabase) return {};
  if (typeof navigator !== 'undefined' && !navigator.onLine) return {};

  const result: Record<string, CafeProfileDoc> = {};
  const now = Date.now();
  const missingIds: string[] = [];

  for (const id of validIds) {
    const cached = ownerProfileMemoryCache.get(id);
    if (cached && now - cached.ts <= OWNER_PROFILE_TTL_MS) {
      if (cached.doc) result[id] = cached.doc;
    } else {
      missingIds.push(id);
    }
  }

  if (missingIds.length === 0) return result;

  try {
    const {data, error} = await supabase
      .from('cafes')
      .select('*')
      .in('place_id', missingIds);

    if (error) {
      if (isQuotaExceededError(error)) throw error;
      return result;
    }

    const seen = new Set<string>();
    for (const row of data ?? []) {
      const parsed = parseProfileRow(row as Record<string, unknown>);
      if (parsed) {
        seen.add(parsed.placeId);
        ownerProfileMemoryCache.set(parsed.placeId, {ts: Date.now(), doc: parsed});
        result[parsed.placeId] = parsed;
      }
    }
    for (const id of missingIds) {
      if (!seen.has(id)) {
        ownerProfileMemoryCache.set(id, {ts: Date.now(), doc: null});
      }
    }
  } catch (err) {
    if (isQuotaExceededError(err)) throw err;
  }

  return result;
}

export async function fetchCafeOwnerData(placeId: string): Promise<CafeOwnerData> {
  if (!isValidPlaceId(placeId) || !isSupabaseConfigured || !supabase) {
    return {status: 'loaded', profile: null, photos: [], menuItems: []};
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {status: 'loaded', profile: null, photos: [], menuItems: []};
  }

  try {
    const [profileRes, photosRes, menuRes] = await Promise.all([
      supabase.from('cafes').select('*').eq('place_id', placeId).maybeSingle(),
      supabase.from('cafe_photos').select('*').eq('place_id', placeId).limit(50),
      supabase.from('cafe_menu_items').select('*').eq('place_id', placeId).limit(100),
    ]);

    if (profileRes.error) {
      throw profileRes.error;
    }

    const profile = profileRes.data
      ? parseProfileRow(profileRes.data as Record<string, unknown>)
      : null;

    const photos: OwnerPhotoDoc[] = [];
    for (const row of photosRes.data ?? []) {
      const parsed = parsePhotoRow(row as Record<string, unknown>);
      if (parsed) photos.push(parsed);
    }

    const menuItems: OwnerMenuItemDoc[] = [];
    for (const row of menuRes.data ?? []) {
      const parsed = parseMenuItemRow(row as Record<string, unknown>);
      if (parsed) menuItems.push(parsed);
    }

    return {status: 'loaded', profile, photos, menuItems};
  } catch (error) {
    if (isQuotaExceededError(error)) {
      return {
        status: 'error',
        profile: null,
        photos: [],
        menuItems: [],
        errorMessage: 'Supabase rate limit reached. Please try again in a moment.',
      };
    }
    if (isOfflineError(error)) {
      return {status: 'loaded', profile: null, photos: [], menuItems: []};
    }
    return {
      status: 'error',
      profile: null,
      photos: [],
      menuItems: [],
      errorMessage: 'Unable to load owner photos and menu right now.',
    };
  }
}

export async function claimOrVerifyCafeProfile(
  placeId: string,
  displayName: string,
  user: AppUser,
): Promise<CafeProfileDoc> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to manage cafe media.');
  }
  if (!isValidPlaceId(placeId)) {
    throw new Error('This cafe has an unsupported ID format.');
  }
  if (!user.emailVerified) {
    throw new Error('Please verify your email address before managing cafe photos and menus.');
  }

  const {data, error} = await supabase
    .from('cafes')
    .select('*')
    .eq('place_id', placeId)
    .maybeSingle();

  if (error) {
    handleDatabaseError(error, OperationType.GET, `cafes/${placeId}`);
  }

  if (data) {
    const existing = parseProfileRow(data as Record<string, unknown>);
    if (!existing) throw new Error('Existing cafe profile is unreadable.');
    if (existing.ownerId !== user.uid) {
      throw new Error('This cafe profile is already managed by another owner account.');
    }
    return existing;
  }

  const safeName = (displayName.trim() || 'Cafe').slice(0, 160);
  const {error: insertErr} = await supabase.from('cafes').insert({
    place_id: placeId,
    owner_id: user.uid,
    display_name: safeName,
    cover_photo_url: '',
    cover_photo_id: '',
  });
  if (insertErr) {
    handleDatabaseError(insertErr, OperationType.CREATE, `cafes/${placeId}`);
  }

  return {
    placeId,
    ownerId: user.uid,
    displayName: safeName,
    coverPhotoUrl: '',
    coverPhotoId: '',
    createdAt: null,
    updatedAt: null,
  };
}

export async function uploadCafePhoto(params: {
  placeId: string;
  displayName: string;
  user: AppUser;
  file: File;
  category: OwnerPhotoCategory;
  caption: string;
}): Promise<{photo: OwnerPhotoDoc; updatedCoverUrl?: string; updatedCoverId?: string}> {
  const {placeId, displayName, user, file, category, caption} = params;
  const fileError = validateImageFile(file);
  if (fileError) throw new Error(fileError);
  if (!VALID_CATEGORIES.includes(category)) throw new Error('Invalid photo category.');

  const profile = await claimOrVerifyCafeProfile(placeId, displayName, user);
  if (!supabase) throw new Error('Supabase is not configured.');

  const photoId = generateRecordId('ph');
  const ext = getSafeFileExtension(file);
  const storagePath = `cafes/${user.uid}/${placeId}/photos/${photoId}.${ext}`;

  const {error: uploadErr} = await supabase.storage
    .from(CAFE_MEDIA_BUCKET)
    .upload(storagePath, file, {contentType: file.type, upsert: false});
  if (uploadErr) {
    throw new Error(formatStorageError(uploadErr));
  }

  const {data: pub} = supabase.storage.from(CAFE_MEDIA_BUCKET).getPublicUrl(storagePath);
  const url = pub.publicUrl;

  const safeCaption = caption.trim().slice(0, 240);
  const {error: insertErr} = await supabase.from('cafe_photos').insert({
    photo_id: photoId,
    place_id: placeId,
    owner_id: user.uid,
    uploader_id: user.uid,
    category,
    url,
    storage_path: storagePath,
    caption: safeCaption,
  });

  if (insertErr) {
    await supabase.storage.from(CAFE_MEDIA_BUCKET).remove([storagePath]).catch(() => {});
    handleDatabaseError(insertErr, OperationType.CREATE, `cafe_photos/${photoId}`);
  }

  let updatedCoverUrl: string | undefined;
  let updatedCoverId: string | undefined;
  if (category === 'cover' || !profile.coverPhotoUrl) {
    const {error: updateErr} = await supabase
      .from('cafes')
      .update({
        display_name: (displayName.trim() || profile.displayName || 'Cafe').slice(0, 160),
        cover_photo_url: url,
        cover_photo_id: photoId,
        updated_at: new Date().toISOString(),
      })
      .eq('place_id', placeId);
    if (updateErr) {
      handleDatabaseError(updateErr, OperationType.UPDATE, `cafes/${placeId}`);
    }
    updatedCoverUrl = url;
    updatedCoverId = photoId;
  }

  return {
    photo: {
      photoId,
      placeId,
      ownerId: user.uid,
      uploaderId: user.uid,
      category,
      url,
      storagePath,
      caption: safeCaption,
      createdAt: null,
      updatedAt: null,
    },
    updatedCoverUrl,
    updatedCoverId,
  };
}

export async function updateCafePhoto(params: {
  placeId: string;
  photo: OwnerPhotoDoc;
  user: AppUser;
  category: OwnerPhotoCategory;
  caption: string;
  setAsCover: boolean;
  displayName: string;
}): Promise<{updatedCoverUrl?: string; updatedCoverId?: string}> {
  const {placeId, photo, user, category, caption, setAsCover, displayName} = params;
  if (photo.ownerId !== user.uid) {
    throw new Error('Only the cafe owner can edit this photo.');
  }
  if (!supabase) throw new Error('Supabase is not configured.');

  const safeCaption = caption.trim().slice(0, 240);
  const {error} = await supabase
    .from('cafe_photos')
    .update({
      category,
      caption: safeCaption,
      updated_at: new Date().toISOString(),
    })
    .eq('photo_id', photo.photoId);

  if (error) {
    handleDatabaseError(error, OperationType.UPDATE, `cafe_photos/${photo.photoId}`);
  }

  if (setAsCover || category === 'cover') {
    const {error: coverErr} = await supabase
      .from('cafes')
      .update({
        display_name: (displayName.trim() || 'Cafe').slice(0, 160),
        cover_photo_url: photo.url,
        cover_photo_id: photo.photoId,
        updated_at: new Date().toISOString(),
      })
      .eq('place_id', placeId);
    if (coverErr) {
      handleDatabaseError(coverErr, OperationType.UPDATE, `cafes/${placeId}`);
    }
    return {updatedCoverUrl: photo.url, updatedCoverId: photo.photoId};
  }

  return {};
}

export async function deleteCafePhoto(params: {
  placeId: string;
  photo: OwnerPhotoDoc;
  user: AppUser;
  currentProfile: CafeProfileDoc | null;
  remainingPhotos: OwnerPhotoDoc[];
}): Promise<{updatedCoverUrl?: string; updatedCoverId?: string}> {
  const {placeId, photo, user, currentProfile, remainingPhotos} = params;
  if (photo.ownerId !== user.uid) {
    throw new Error('Only the cafe owner can delete this photo.');
  }
  if (!supabase) throw new Error('Supabase is not configured.');

  const {error} = await supabase.from('cafe_photos').delete().eq('photo_id', photo.photoId);
  if (error) {
    handleDatabaseError(error, OperationType.DELETE, `cafe_photos/${photo.photoId}`);
  }

  if (photo.storagePath) {
    await supabase.storage.from(CAFE_MEDIA_BUCKET).remove([photo.storagePath]).catch(() => {});
  }

  if (currentProfile && currentProfile.coverPhotoId === photo.photoId) {
    const nextCover =
      remainingPhotos.find((p) => p.category === 'cover') ?? remainingPhotos[0] ?? null;
    const nextUrl = nextCover?.url ?? '';
    const nextId = nextCover?.photoId ?? '';
    const {error: coverErr} = await supabase
      .from('cafes')
      .update({
        display_name: (currentProfile.displayName || 'Cafe').slice(0, 160),
        cover_photo_url: nextUrl,
        cover_photo_id: nextId,
        updated_at: new Date().toISOString(),
      })
      .eq('place_id', placeId);
    if (coverErr) {
      handleDatabaseError(coverErr, OperationType.UPDATE, `cafes/${placeId}`);
    }
    return {updatedCoverUrl: nextUrl, updatedCoverId: nextId};
  }

  return {};
}

export async function addCafeMenuItem(params: {
  placeId: string;
  displayName: string;
  user: AppUser;
  category: string;
  name: string;
  price: string;
  description: string;
  file?: File | null;
}): Promise<OwnerMenuItemDoc> {
  const {placeId, displayName, user, category, name, price, description, file} = params;
  const safeCategory = category.trim().slice(0, 60);
  const safeName = name.trim().slice(0, 120);
  const safePrice = price.trim().slice(0, 40);
  const safeDescription = description.trim().slice(0, 300);

  if (!safeCategory) throw new Error('Please enter a menu category.');
  if (!safeName) throw new Error('Please enter the food or drink name.');
  if (!safePrice) throw new Error('Please enter the price.');
  if (file) {
    const fileError = validateImageFile(file);
    if (fileError) throw new Error(fileError);
  }

  await claimOrVerifyCafeProfile(placeId, displayName, user);
  if (!supabase) throw new Error('Supabase is not configured.');

  const itemId = generateRecordId('mi');
  let photoUrl = '';
  let storagePath = '';

  if (file) {
    const ext = getSafeFileExtension(file);
    storagePath = `cafes/${user.uid}/${placeId}/menu/${itemId}.${ext}`;
    const {error: uploadErr} = await supabase.storage
      .from(CAFE_MEDIA_BUCKET)
      .upload(storagePath, file, {contentType: file.type, upsert: false});
    if (uploadErr) {
      throw new Error(formatStorageError(uploadErr));
    }
    const {data: pub} = supabase.storage.from(CAFE_MEDIA_BUCKET).getPublicUrl(storagePath);
    photoUrl = pub.publicUrl;
  }

  const {error: insertErr} = await supabase.from('cafe_menu_items').insert({
    item_id: itemId,
    place_id: placeId,
    owner_id: user.uid,
    uploader_id: user.uid,
    category: safeCategory,
    name: safeName,
    price: safePrice,
    description: safeDescription,
    photo_url: photoUrl,
    storage_path: storagePath,
  });

  if (insertErr) {
    if (storagePath) {
      await supabase.storage.from(CAFE_MEDIA_BUCKET).remove([storagePath]).catch(() => {});
    }
    handleDatabaseError(insertErr, OperationType.CREATE, `cafe_menu_items/${itemId}`);
  }

  return {
    itemId,
    placeId,
    ownerId: user.uid,
    uploaderId: user.uid,
    category: safeCategory,
    name: safeName,
    price: safePrice,
    description: safeDescription,
    photoUrl,
    storagePath,
    createdAt: null,
    updatedAt: null,
  };
}

export async function updateCafeMenuItem(params: {
  placeId: string;
  item: OwnerMenuItemDoc;
  user: AppUser;
  category: string;
  name: string;
  price: string;
  description: string;
  file?: File | null;
  removePhoto?: boolean;
}): Promise<OwnerMenuItemDoc> {
  const {placeId, item, user, category, name, price, description, file, removePhoto} = params;
  if (item.ownerId !== user.uid) {
    throw new Error('Only the cafe owner can edit this menu item.');
  }
  if (!supabase) throw new Error('Supabase is not configured.');

  const safeCategory = category.trim().slice(0, 60);
  const safeName = name.trim().slice(0, 120);
  const safePrice = price.trim().slice(0, 40);
  const safeDescription = description.trim().slice(0, 300);

  if (!safeCategory) throw new Error('Please enter a menu category.');
  if (!safeName) throw new Error('Please enter the food or drink name.');
  if (!safePrice) throw new Error('Please enter the price.');

  let nextPhotoUrl = item.photoUrl;
  let nextStoragePath = item.storagePath;
  const oldStoragePath = item.storagePath;

  if (file) {
    const fileError = validateImageFile(file);
    if (fileError) throw new Error(fileError);
    const ext = getSafeFileExtension(file);
    const uniqueSuffix = Date.now().toString(36);
    nextStoragePath = `cafes/${user.uid}/${placeId}/menu/${item.itemId}_${uniqueSuffix}.${ext}`;
    const {error: uploadErr} = await supabase.storage
      .from(CAFE_MEDIA_BUCKET)
      .upload(nextStoragePath, file, {contentType: file.type, upsert: false});
    if (uploadErr) {
      throw new Error(formatStorageError(uploadErr));
    }
    const {data: pub} = supabase.storage.from(CAFE_MEDIA_BUCKET).getPublicUrl(nextStoragePath);
    nextPhotoUrl = pub.publicUrl;
  } else if (removePhoto) {
    nextPhotoUrl = '';
    nextStoragePath = '';
  }

  const {error: updateErr} = await supabase
    .from('cafe_menu_items')
    .update({
      category: safeCategory,
      name: safeName,
      price: safePrice,
      description: safeDescription,
      photo_url: nextPhotoUrl,
      storage_path: nextStoragePath,
      updated_at: new Date().toISOString(),
    })
    .eq('item_id', item.itemId);

  if (updateErr) {
    handleDatabaseError(updateErr, OperationType.UPDATE, `cafe_menu_items/${item.itemId}`);
  }

  if ((file || removePhoto) && oldStoragePath && oldStoragePath !== nextStoragePath) {
    await supabase.storage.from(CAFE_MEDIA_BUCKET).remove([oldStoragePath]).catch(() => {});
  }

  return {
    ...item,
    category: safeCategory,
    name: safeName,
    price: safePrice,
    description: safeDescription,
    photoUrl: nextPhotoUrl,
    storagePath: nextStoragePath,
  };
}

export async function deleteCafeMenuItem(params: {
  placeId: string;
  item: OwnerMenuItemDoc;
  user: AppUser;
}): Promise<void> {
  const {item, user} = params;
  if (item.ownerId !== user.uid) {
    throw new Error('Only the cafe owner can delete this menu item.');
  }
  if (!supabase) throw new Error('Supabase is not configured.');

  const {error} = await supabase.from('cafe_menu_items').delete().eq('item_id', item.itemId);
  if (error) {
    handleDatabaseError(error, OperationType.DELETE, `cafe_menu_items/${item.itemId}`);
  }

  if (item.storagePath) {
    await supabase.storage.from(CAFE_MEDIA_BUCKET).remove([item.storagePath]).catch(() => {});
  }
}
