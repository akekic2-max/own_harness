import type { MessageKey } from "./i18n";

type Translate = (key: MessageKey) => string;

/**
 * Schneidet die Mitte eines Bildes quadratisch zu und verkleinert sie auf 256 Pixel. So bleibt die
 * Datei klein und passt in den runden Rahmen.
 */
export async function cropToSquarePng(file: File, t: Translate): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url, t);
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    if (!side) throw new Error(t("agent.image.unreadable"));
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) throw new Error(t("agent.image.unsupported"));
    context.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      256,
      256,
    );
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error(t("agent.image.saveFailed")));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Lädt ein Bild fertig, bevor es gezeichnet wird. */
function loadImage(url: string, t: Translate): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(t("agent.image.unreadable")));
    image.src = url;
  });
}
