// Profile photos — SPYDEX DRAFTX.
// Two modes, same UI:
//   supabase mode — the resized photo uploads to the `avatars` Storage
//     bucket (migration 0015, NOT run live yet) at
//     <userId>/avatar.jpg, and profiles.avatar_url stores its public URL.
//     The upload goes through XHR so the UI gets REAL progress events.
//     When the bucket does not exist yet the server answers 404 /
//     "Bucket not found" — that maps to the honest 'storage-not-configured'
//     error, never a fake success.
//   local mode — the resized photo is stored as a data URL on the local
//     user record (User.avatarUrl in store.ts). Genuine local storage,
//     not a fake upload.
// The avatar colour stays the fallback everywhere a photo is absent.
"use client";
import { getSession, getUsers, saveUsers, setSession } from "./store";
import { getBackendMode, getSupabase, updateProfile } from "./supabase";

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
export const AVATAR_SIZE = 256;

export type AvatarErrorCode =
  | "not-image"
  | "too-large"
  | "storage-not-configured"
  | "upload-failed"
  | "not-logged-in";

/** Pure client validation for a picked file: image type, max ~2 MB. */
export function validateAvatarFile(file: { type: string; size: number }): { ok: true } | { ok: false; code: AvatarErrorCode; message: string } {
  if (!file.type.startsWith("image/")) {
    return { ok: false, code: "not-image", message: "That file is not an image — pick a JPG, PNG, WebP or GIF photo." };
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return { ok: false, code: "too-large", message: `That photo is ${(file.size / 1024 / 1024).toFixed(1)} MB — photos must be under 2 MB.` };
  }
  return { ok: true };
}

/** Map a Storage REST failure to an honest error code. A 404 / "Bucket not
 * found" means migration 0015 has not been run live yet — the UI must say
 * so instead of pretending the upload worked. Pure (unit-tested). */
export function storageErrorCode(status: number, bodyText: string): AvatarErrorCode {
  const body = (bodyText || "").toLowerCase();
  if (status === 404 || body.includes("bucket not found") || body.includes("bucket does not exist")) return "storage-not-configured";
  return "upload-failed";
}

export const AVATAR_ERROR_MESSAGES: Record<AvatarErrorCode, string> = {
  "not-image": "That file is not an image — pick a JPG, PNG, WebP or GIF photo.",
  "too-large": "That photo is over 2 MB — pick a smaller one.",
  "storage-not-configured": "Photo storage isn't set up on the server yet — your colour avatar is still showing.",
  "upload-failed": "The photo could not be uploaded — check your connection and try again.",
  "not-logged-in": "Log in to add a profile photo.",
};

/** Center-crop to a square, resize to 256×256, JPEG ~0.85. Browser-only
 * (canvas). Returns a Blob ready to upload or store. */
export async function resizeImageToSquare(file: Blob, size = AVATAR_SIZE): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = Math.floor((bitmap.width - side) / 2);
  const sy = Math.floor((bitmap.height - side) / 2);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("resize-failed");
  return blob;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("read-failed"));
    r.readAsDataURL(blob);
  });
}

export function publicAvatarUrl(userId: string): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return null;
  return `${url}/storage/v1/object/public/avatars/${userId}/avatar.jpg`;
}

export interface UploadResult { ok: boolean; avatarUrl?: string | null; code?: AvatarErrorCode }

/** Upload a profile photo. `onProgress` receives real 0–100 upload
 * progress (Supabase mode only — local mode stores instantly). */
export async function uploadAvatar(
  userId: string,
  file: File,
  onProgress?: (pct: number) => void,
): Promise<UploadResult> {
  const v = validateAvatarFile(file);
  if (!v.ok) return { ok: false, code: v.code };
  if (getBackendMode() === "supabase") {
    const sb = getSupabase();
    if (!sb) return { ok: false, code: "storage-not-configured" };
    const { data: sessionData } = await sb.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) return { ok: false, code: "not-logged-in" };
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const resized = await resizeImageToSquare(file);
    // XHR (not fetch) so the UI gets real upload progress events.
    const status = await new Promise<{ status: number; text: string }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${url}/storage/v1/object/avatars/${userId}/avatar.jpg`);
      xhr.setRequestHeader("apikey", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.setRequestHeader("x-upsert", "true");
      xhr.setRequestHeader("Content-Type", "image/jpeg");
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
      xhr.onerror = () => reject(new Error("network-error"));
      xhr.send(resized);
    }).catch(() => null);
    if (!status) return { ok: false, code: "upload-failed" };
    if (status.status < 200 || status.status >= 300) {
      return { ok: false, code: storageErrorCode(status.status, status.text) };
    }
    const avatarUrl = publicAvatarUrl(userId);
    const saved = await updateProfile(userId, { avatar_url: avatarUrl });
    if (!saved) return { ok: false, code: "upload-failed" };
    if (onProgress) onProgress(100);
    return { ok: true, avatarUrl };
  }
  // Local mode: the resized photo lives on the local user record.
  const resized = await resizeImageToSquare(file);
  const dataUrl = await blobToDataUrl(resized);
  const users = getUsers();
  const i = users.findIndex((u) => u.id === userId);
  if (i < 0) return { ok: false, code: "not-logged-in" };
  users[i] = { ...users[i], avatarUrl: dataUrl };
  saveUsers(users);
  const session = getSession();
  if (session?.id === userId) setSession(users[i]);
  if (onProgress) onProgress(100);
  return { ok: true, avatarUrl: dataUrl };
}

/** Remove a profile photo: delete the Storage object (Supabase mode) and
 * clear avatar_url / avatarUrl. The colour avatar returns everywhere. */
export async function removeAvatar(userId: string): Promise<boolean> {
  if (getBackendMode() === "supabase") {
    const sb = getSupabase();
    if (!sb) return false;
    // Best effort on the object itself — the profile row is the source of
    // truth for what the UI shows, and it must clear either way.
    await sb.storage.from("avatars").remove([`${userId}/avatar.jpg`]);
    return updateProfile(userId, { avatar_url: null });
  }
  const users = getUsers();
  const i = users.findIndex((u) => u.id === userId);
  if (i < 0) return false;
  delete users[i].avatarUrl;
  saveUsers(users);
  const session = getSession();
  if (session?.id === userId) setSession(users[i]);
  return true;
}
