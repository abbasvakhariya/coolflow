const MAX_PHOTO_BYTES = 500_000;
const MAX_EDGE = 1600;

function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not prepare this photo. Try another image.")), "image/jpeg", quality);
  });
}

export async function compressPhoto(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    throw new Error("Choose a JPG, PNG, or WebP photo.");
  }

  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error("This photo format is not supported. Choose a JPG, PNG, or WebP photo."); }

  try {
    let edge = MAX_EDGE;
    while (edge >= 640) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare this photo. Try another image.");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of [0.82, 0.72, 0.62, 0.52, 0.42]) {
        const blob = await canvasBlob(canvas, quality);
        if (blob.size <= MAX_PHOTO_BYTES) {
          return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("Could not read the compressed photo."));
            reader.readAsDataURL(blob);
          });
        }
      }
      edge = Math.floor(edge * 0.8);
    }
  } finally { bitmap.close(); }

  throw new Error("This photo is still too large after compression. Try cropping it and selecting it again.");
}
