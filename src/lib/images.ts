import type { RecipeImage } from "../types";
import { createId } from "../data/defaultData";

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Kuvan lukeminen epäonnistui."));
    reader.readAsDataURL(file);
  });
}

export function resizeDataUrl(dataUrl: string, maxWidth: number, maxHeight: number, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return reject(new Error("Kuvan käsittely epäonnistui."));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      // Browser decoding applies EXIF orientation before drawing; WebP keeps synced files compact.
      resolve(canvas.toDataURL("image/webp", quality));
    };
    image.onerror = () => reject(new Error("Kuvaa ei voitu avata."));
    image.src = dataUrl;
  });
}

export async function prepareImage(file: File, primary: boolean): Promise<RecipeImage> {
  if (!file.type.startsWith("image/")) throw new Error("Valittu tiedosto ei ole kuva.");
  if (file.size > 25 * 1024 * 1024) throw new Error("Kuva on liian suuri. Enimmäiskoko on 25 Mt.");
  const source = await readAsDataUrl(file);
  const [dataUrl, thumbnailDataUrl] = await Promise.all([
    resizeDataUrl(source, 1800, 1800, 0.82),
    resizeDataUrl(source, 420, 420, 0.7),
  ]);
  return { id: createId(), name: file.name || "Leikepöydän kuva", dataUrl, thumbnailDataUrl, isPrimary: primary };
}

export async function prepareEmbeddedImage(dataUrl: string, name: string, primary: boolean): Promise<RecipeImage> {
  const [large, thumbnail] = await Promise.all([
    resizeDataUrl(dataUrl, 1800, 1800, 0.82),
    resizeDataUrl(dataUrl, 420, 420, 0.7),
  ]);
  return { id: createId(), name, dataUrl: large, thumbnailDataUrl: thumbnail, isPrimary: primary };
}
