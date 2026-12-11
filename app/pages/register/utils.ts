const MAX_AVATAR_FILE_SIZE_BYTES = 10 * 1024 * 1024;

const AVATAR_FILE_ACCEPT = ".bmp,.gif,.jpg,.jpeg,.png,.webp";

const avatarFileExtension = /\.(?:bmp|gif|jpe?g|png|webp)$/i;

const avatarMimeTypes = new Set([
  "image/bmp",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/x-ms-bmp"
]);

function isAvatarImageFile(file: File): boolean {
  if (file.type && file.type !== "application/octet-stream") {
    return avatarMimeTypes.has(file.type);
  }

  return avatarFileExtension.test(file.name);
}

function isAvatarFileSizeAllowed(file: File): boolean {
  return file.size <= MAX_AVATAR_FILE_SIZE_BYTES;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.addEventListener("load", () => {
      resolve(String(reader.result || ""));
    });
    reader.addEventListener("error", () => {
      reject(new Error("头像读取失败"));
    });
    reader.readAsDataURL(file);
  });
}

export {
  AVATAR_FILE_ACCEPT,
  isAvatarFileSizeAllowed,
  isAvatarImageFile,
  MAX_AVATAR_FILE_SIZE_BYTES,
  readFileAsBase64
};
