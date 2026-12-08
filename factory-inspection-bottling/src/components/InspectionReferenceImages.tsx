import { useEffect, useState } from "react";
import type { TemplateVersion } from "../types";
import type { PreparedImage } from "../lib/prepared-form";

export type InspectionReferenceImage = PreparedImage & { url: string };

export function useInspectionReferenceImages(template: TemplateVersion | null) {
  const [loaded, setLoaded] = useState<{
    id: string;
    images: InspectionReferenceImage[];
    error?: string;
  }>();
  useEffect(() => {
    if (!template || template.printProfile !== "prepared-sheet") return;
    let active = true;
    const urls: string[] = [];
    void (async () => {
      try {
        const { loadPreparedForm } = await import("../services/prepared-forms");
        const { manifest, archive } = await loadPreparedForm(template);
        const images: InspectionReferenceImage[] = [];
        for (const image of manifest.images) {
          if (!image.itemId && !image.group) continue;
          const match = /^image-\d+\.(png|jpe?g)$/i.exec(image.path);
          const file = archive.file(image.path);
          if (!match || !file) throw Error("ไม่พบรูปประกอบของฉบับนี้");
          const bytes = await file.async("arraybuffer");
          if (!active) return;
          const url = URL.createObjectURL(
            new Blob([bytes], {
              type: match[1] === "png" ? "image/png" : "image/jpeg",
            }),
          );
          urls.push(url);
          images.push({ ...image, url });
        }
        if (active) setLoaded({ id: template.id, images });
      } catch {
        if (active)
          setLoaded({
            id: template.id,
            images: [],
            error: "โหลดรูปประกอบแบบฟอร์มไม่ได้",
          });
      }
    })();
    return () => {
      active = false;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [template]);
  return loaded?.id === template?.id ? loaded : undefined;
}

export function InspectionReferenceImages({
  images,
}: {
  images: InspectionReferenceImage[];
}) {
  if (!images.length) return null;
  return (
    <details className="inspection-reference-images">
      <summary>รูปประกอบ ({images.length})</summary>
      <div>
        {images.map((image) => (
          <a
            key={image.path}
            href={image.url}
            target="_blank"
            rel="noreferrer"
            aria-label={image.description + " · เปิดรูปเต็ม"}
          >
            <img src={image.url} alt={image.description} loading="lazy" />
            <span>เปิดรูปเต็ม</span>
          </a>
        ))}
      </div>
    </details>
  );
}
