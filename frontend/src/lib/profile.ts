"use client";

/*
 * Trang cá nhân của người đang đăng nhập.
 * Ảnh bìa lưu Supabase Storage (bucket "avatars", file `<userId>/banner-*.jpg`) và địa chỉ ảnh ở
 * user_metadata.sp_banner; giới thiệu ở sp_bio, trường/ngành ở sp_school. Ảnh đại diện dùng chung
 * cách lưu với trang Cài đặt (sp_avatar).
 */
import { useAuth } from "@/components/auth-provider";
import { getAuthClient } from "@/lib/auth";
import { tx } from "@/lib/i18n";

export const AVATAR_BUCKET = "avatars";
export const MAX_IMAGE_MB = 5;
export const BIO_MAX = 160;
export const SCHOOL_MAX = 80;

export function useProfileMeta() {
  const { user } = useAuth();
  const meta = user?.user_metadata || {};
  const joined = user?.created_at ? new Date(user.created_at) : null;
  return {
    userId: user?.id || "",
    email: user?.email || "",
    banner: typeof meta.sp_banner === "string" ? meta.sp_banner : "",
    bio: typeof meta.sp_bio === "string" ? meta.sp_bio : "",
    school: typeof meta.sp_school === "string" ? meta.sp_school : "",
    joined: joined && !Number.isNaN(joined.getTime()) ? `${joined.getMonth() + 1}/${joined.getFullYear()}` : "",
  };
}

export function imageFileError(file: File | undefined) {
  if (!file) return tx("Chưa chọn ảnh.");
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return tx("Chỉ nhận ảnh PNG, JPG hoặc WEBP.");
  if (file.size > MAX_IMAGE_MB * 1024 * 1024) return tx("Ảnh quá lớn, chọn ảnh dưới {0}MB nhé.", [MAX_IMAGE_MB]);
  return "";
}

/* Thu nhỏ ảnh bìa (rộng tối đa 1600px) và nén JPG để tải nhanh */
async function shrinkBanner(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(tx("Không đọc được ảnh này.")));
      el.src = url;
    });
    const scale = Math.min(1, 1600 / img.naturalWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(tx("Không nén được ảnh.")))), "image/jpeg", 0.85)
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function cleanup(userId: string, prefix: string, keepPath: string) {
  const client = getAuthClient();
  if (!client) return;
  const { data } = await client.storage.from(AVATAR_BUCKET).list(userId);
  const stale = (data || [])
    .filter((f) => f.name.startsWith(prefix))
    .map((f) => `${userId}/${f.name}`)
    .filter((path) => path !== keepPath);
  if (stale.length) await client.storage.from(AVATAR_BUCKET).remove(stale);
}

async function upload(userId: string, blob: Blob, name: string) {
  const client = getAuthClient();
  if (!client || !userId) throw new Error(tx("Chưa kết nối Supabase."));
  const path = `${userId}/${name}`;
  const { error } = await client.storage.from(AVATAR_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
  if (error) throw error;
  return { path, url: client.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl };
}

async function updateMeta(data: Record<string, string>) {
  const client = getAuthClient();
  if (!client) throw new Error(tx("Chưa kết nối Supabase."));
  const { error } = await client.auth.updateUser({ data });
  if (error) throw error;
}

export async function uploadBanner(userId: string, file: File) {
  const blob = await shrinkBanner(file);
  const { path, url } = await upload(userId, blob, `banner-${Date.now()}.jpg`);
  await updateMeta({ sp_banner: url });
  await cleanup(userId, "banner-", path).catch(() => undefined);
}

export async function removeBanner(userId: string) {
  await updateMeta({ sp_banner: "" });
  await cleanup(userId, "banner-", "").catch(() => undefined);
}

/* Ảnh đại diện đã cắt (khung AvatarCropper) — cùng cách lưu với trang Cài đặt */
export async function uploadAvatar(userId: string, blob: Blob) {
  const extension = blob.type === "image/webp" ? "webp" : "jpg";
  const { path, url } = await upload(userId, blob, `avatar-${Date.now()}.${extension}`);
  await updateMeta({ sp_avatar: url });
  await cleanup(userId, "avatar-", path).catch(() => undefined);
}

export async function saveAbout(bio: string, school: string) {
  await updateMeta({ sp_bio: bio.trim().slice(0, BIO_MAX), sp_school: school.trim().slice(0, SCHOOL_MAX) });
}

export function storageError(error: unknown) {
  const text = (error instanceof Error ? error.message : String(error || "")).toLowerCase();
  if (text.includes("bucket not found")) return tx("Chưa có kho ảnh “avatars” trên Supabase. Chạy lệnh SQL tạo kho ảnh rồi thử lại.");
  if (text.includes("row-level security") || text.includes("unauthorized") || text.includes("403"))
    return tx("Supabase chưa cho phép tải ảnh lên. Kiểm tra lại lệnh SQL phân quyền kho ảnh.");
  if (text.includes("payload too large") || text.includes("exceeded")) return tx("Ảnh quá lớn, chọn ảnh dưới {0}MB nhé.", [MAX_IMAGE_MB]);
  return error instanceof Error && error.message ? error.message : tx("Có lỗi xảy ra, vui lòng thử lại.");
}
