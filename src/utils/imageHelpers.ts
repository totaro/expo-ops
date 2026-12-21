import type { UploadedImage } from "../types/booth";

const VALID_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export async function readImageFile(file: File): Promise<UploadedImage> {
  if (!VALID_MIME_TYPES.has(file.type)) {
    throw new Error("Unsupported file format. Please upload a PNG, JPG, or WEBP image.");
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Failed to read image file."));
      }
    };
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.readAsDataURL(file);
  });

  const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("Invalid image data."));
    img.src = dataUrl;
  });

  const base64 = dataUrl.split(",")[1] || "";

  return {
    fileName: file.name,
    mimeType: file.type,
    dataUrl,
    base64,
    width: dims.width,
    height: dims.height,
    byteSize: file.size,
  };
}

export function loadHtmlImage(
  src: string,
  errorMessage = "Failed to load image."
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    if (!src.startsWith("data:")) {
      el.crossOrigin = "anonymous";
    }
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(errorMessage));
    el.src = src;
  });
}

export function renderImageToJpegCanvas(
  imgEl: HTMLImageElement,
  fallbackWidth: number,
  fallbackHeight: number,
  maxDimension: number
): { canvas: HTMLCanvasElement; width: number; height: number } | null {
  const srcW = imgEl.naturalWidth || fallbackWidth;
  const srcH = imgEl.naturalHeight || fallbackHeight;
  const longestSide = Math.max(srcW, srcH);
  const scale = longestSide > maxDimension ? maxDimension / longestSide : 1;

  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // Paint a white backing so transparent PNG floor plans don't turn black in JPEG
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(imgEl, 0, 0, targetW, targetH);

  return { canvas, width: srcW, height: srcH };
}

export async function prepareImageForApi(
  image: UploadedImage,
  maxDimension = 2048,
  quality = 0.85
): Promise<{ mimeType: string; data: string }> {
  const imgEl = await loadHtmlImage(
    image.dataUrl,
    "Failed to prepare image for upload."
  );
  const rendered = renderImageToJpegCanvas(
    imgEl,
    image.width,
    image.height,
    maxDimension
  );
  if (!rendered) {
    return { mimeType: image.mimeType, data: image.base64 };
  }

  const jpegUrl = rendered.canvas.toDataURL("image/jpeg", quality);
  const jpegBase64 = jpegUrl.split(",")[1] || "";
  return { mimeType: "image/jpeg", data: jpegBase64 };
}

function canvasToUploadedImage(
  canvas: HTMLCanvasElement,
  fileName: string
): Promise<UploadedImage> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Failed to create sample image."));
        return;
      }
      const dataUrl = canvas.toDataURL("image/png");
      const base64 = dataUrl.split(",")[1] || "";
      resolve({
        fileName,
        mimeType: "image/png",
        dataUrl,
        base64,
        width: canvas.width,
        height: canvas.height,
        byteSize: blob.size,
      });
    }, "image/png");
  });
}

export async function createSampleFloorPlanAssets(): Promise<{
  floorPlan: UploadedImage;
  referenceExample: UploadedImage;
  instructions: string;
}> {
  const width = 1400;
  const height = 920;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("Canvas 2D context unavailable.");
  }

  // Crisp CAD architectural drafting sheet
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, height);

  // Outer hall walls
  ctx.strokeStyle = "#1E293B";
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, width - 96, height - 96);

  // Subtle architectural grid
  ctx.strokeStyle = "#F1F5F9";
  ctx.lineWidth = 1;
  for (let x = 96; x < width - 48; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 50);
    ctx.lineTo(x, height - 50);
    ctx.stroke();
  }
  for (let y = 96; y < height - 48; y += 48) {
    ctx.beginPath();
    ctx.moveTo(50, y);
    ctx.lineTo(width - 50, y);
    ctx.stroke();
  }

  // Hall header block
  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText("HALL B — EXHIBITION FLOOR PLAN", 72, 92);
  ctx.fillStyle = "#64748B";
  ctx.font = "13px monospace";
  ctx.fillText("SCALE 1:200  |  ALL DIMENSIONS IN METERS", 72, 114);

  const drawBooth = (
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    dimText: string
  ) => {
    ctx.fillStyle = "#FFF7ED";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#DC2626";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = "#0F172A";
    ctx.font = "bold 20px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + w / 2, y + h / 2 - 8);

    ctx.fillStyle = "#64748B";
    ctx.font = "12px monospace";
    ctx.fillText(dimText, x + w / 2, y + h / 2 + 14);
  };

  // Top row booths (A101 - A106)
  const topLabels = ["A101", "A102", "A103", "A104", "A105", "A106"];
  topLabels.forEach((lbl, idx) => {
    drawBooth(100 + idx * 195, 150, 185, 130, lbl, "6x4m");
  });

  // Aisle 1 label (noise to ignore)
  ctx.fillStyle = "#475569";
  ctx.font = "bold 15px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("AISLE 100 — MAIN CONCOURSE", width / 2, 332);

  // Middle Island Left (B201 - B204)
  const bLeft = [
    { x: 120, y: 380, w: 170, h: 120, l: "B201", d: "5x4m" },
    { x: 290, y: 380, w: 170, h: 120, l: "B202", d: "5x4m" },
    { x: 120, y: 500, w: 170, h: 120, l: "B203", d: "5x4m" },
    { x: 290, y: 500, w: 170, h: 120, l: "B204", d: "5x4m" },
  ];
  bLeft.forEach((b) => drawBooth(b.x, b.y, b.w, b.h, b.l, b.d));

  // Middle Island Right (B205 - B208)
  const bRight = [
    { x: 580, y: 380, w: 170, h: 120, l: "B205", d: "5x4m" },
    { x: 750, y: 380, w: 170, h: 120, l: "B206", d: "5x4m" },
    { x: 580, y: 500, w: 170, h: 120, l: "B207", d: "5x4m" },
    { x: 750, y: 500, w: 170, h: 120, l: "B208", d: "5x4m" },
  ];
  bRight.forEach((b) => drawBooth(b.x, b.y, b.w, b.h, b.l, b.d));

  // Pavilion C on the right (C301 - C302)
  drawBooth(1020, 380, 260, 115, "C301", "8x4m");
  drawBooth(1020, 505, 260, 115, "C302", "8x4m");

  // Aisle 2 label
  ctx.fillStyle = "#475569";
  ctx.font = "bold 15px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("AISLE 200", 520, 675);

  // Bottom Row (D401 - D405)
  const dLabels = ["D401", "D402", "D403", "D404", "D405"];
  dLabels.forEach((lbl, idx) => {
    drawBooth(120 + idx * 232, 715, 215, 115, lbl, "6x3.5m");
  });

  // Structural columns & non-booth elements (noise)
  ctx.fillStyle = "#1E293B";
  for (const px of [520, 965]) {
    for (const py of [330, 650]) {
      ctx.fillRect(px - 8, py - 8, 16, 16);
      ctx.font = "11px monospace";
      ctx.fillText("COL", px, py + 20);
    }
  }

  // Exit doors
  ctx.strokeStyle = "#0F172A";
  ctx.lineWidth = 2;
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(width - 140, 48, 80, 14);
  ctx.fillStyle = "#0F172A";
  ctx.font = "bold 11px sans-serif";
  ctx.fillText("FIRE EXIT", width - 100, 74);

  // Reference Example (annotated snippet of a booth cluster)
  const refCanvas = document.createElement("canvas");
  refCanvas.width = 480;
  refCanvas.height = 300;
  const rctx = refCanvas.getContext("2d");
  if (!rctx) {
    throw new Error("Canvas 2D context unavailable.");
  }

  rctx.fillStyle = "#FFFFFF";
  rctx.fillRect(0, 0, 480, 300);

  rctx.fillStyle = "#FFF7ED";
  rctx.fillRect(48, 56, 180, 130);
  rctx.strokeStyle = "#DC2626";
  rctx.lineWidth = 3;
  rctx.strokeRect(48, 56, 180, 130);

  rctx.fillStyle = "#0F172A";
  rctx.font = "bold 22px sans-serif";
  rctx.textAlign = "center";
  rctx.textBaseline = "middle";
  rctx.fillText("B201", 138, 112);

  rctx.fillStyle = "#64748B";
  rctx.font = "13px monospace";
  rctx.fillText("5x4m", 138, 138);

  // Annotation callouts on reference image
  rctx.strokeStyle = "#2563EB";
  rctx.lineWidth = 2;
  rctx.setLineDash([5, 4]);
  rctx.strokeRect(42, 50, 192, 142);
  rctx.setLineDash([]);

  rctx.fillStyle = "#2563EB";
  rctx.font = "bold 13px sans-serif";
  rctx.textAlign = "left";
  rctx.fillText("Booth boundary (red solid border)", 252, 82);
  rctx.fillText("Booth number (bold ID like B201)", 252, 118);
  rctx.fillStyle = "#DC2626";
  rctx.fillText("Ignore dimension text (e.g. 5x4m)", 252, 154);

  rctx.fillStyle = "#475569";
  rctx.font = "12px sans-serif";
  rctx.fillText("Reference guide: Detect red-outlined booths only.", 48, 248);

  const [floorPlan, referenceExample] = await Promise.all([
    canvasToUploadedImage(canvas, "sample_hall_b_floorplan.png"),
    canvasToUploadedImage(refCanvas, "sample_booth_reference.png"),
  ]);

  return {
    floorPlan,
    referenceExample,
    instructions:
      "Booths are outlined in red lines with a light cream fill. Booth numbers are bold black alphanumeric codes (like A101, B201, C301, D401). Ignore dimension labels (e.g. 6x4m, 5x4m), aisle markers (AISLE 100), structural columns (COL), and FIRE EXIT markers.",
  };
}
