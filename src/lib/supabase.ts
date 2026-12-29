import {createClient, type SupabaseClient} from '@supabase/supabase-js';
import type {AppUser} from './authTypes';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

const isValidSupabaseUrl = /^https?:\/\/.+/i.test(supabaseUrl);
export const isSupabaseConfigured = Boolean(isValidSupabaseUrl && supabaseAnonKey);

let clerkTokenGetter: (() => Promise<string | null>) | null = null;
let currentAppUser: AppUser | null = null;

export function setSupabaseAuthBridge(
  getToken: (() => Promise<string | null>) | null,
  user: AppUser | null,
): void {
  clerkTokenGetter = getToken;
  currentAppUser = user;
}

export function getCurrentAppUser(): AppUser | null {
  return currentAppUser;
}

function createSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) {
    if (supabaseUrl || supabaseAnonKey) {
      console.error(
        'Invalid Supabase configuration: VITE_SUPABASE_URL must start with https:// (do not paste the variable name as its value).',
      );
    }
    return null;
  }
  try {
    return createClient(supabaseUrl, supabaseAnonKey, {
      accessToken: async () => {
        if (!clerkTokenGetter) return null;
        try {
          return await clerkTokenGetter();
        } catch {
          return null;
        }
      },
    });
  } catch (err) {
    console.error('Failed to initialize Supabase client:', err);
    return null;
  }
}

export const supabase: SupabaseClient | null = createSupabaseClient();

export const CAFE_MEDIA_BUCKET = 'cafe-media';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleDatabaseError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as {message?: unknown}).message)
        : String(error);
  console.error('Supabase Error: ', JSON.stringify({operationType, path, error: message}));
  throw new Error(message || 'Database request failed.');
}

export function isQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.toLowerCase().includes('quota exceeded') || msg.toLowerCase().includes('rate limit');
}

export function isOfflineError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network')
  );
}

// Keep alias exports for minimal edits across existing files
export const isOfflineFirestoreError = isOfflineError;
export const handleFirestoreError = handleDatabaseError;
