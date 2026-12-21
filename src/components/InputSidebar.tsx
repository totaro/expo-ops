import { useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import { Upload, X, Loader2, Play, Image as ImageIcon, FileText } from "lucide-react";
import type { GeminiModelId, ReasoningDepth, UploadedImage } from "../types/booth";
import { formatBytes, readImageFile } from "../utils/imageHelpers";

interface InputSidebarProps {
  floorPlan: UploadedImage | null;
  referenceExample: UploadedImage | null;
  instructions: string;
  selectedModel: GeminiModelId;
  reasoningDepth: ReasoningDepth;
  isAnalyzing: boolean;
  onFloorPlanChange: (image: UploadedImage | null) => void;
  onReferenceExampleChange: (image: UploadedImage | null) => void;
  onInstructionsChange: (value: string) => void;
  onModelChange: (model: GeminiModelId) => void;
  onReasoningDepthChange: (depth: ReasoningDepth) => void;
  onAnalyze: () => void;
  onUploadError: (message: string) => void;
}

interface DropZoneProps {
  label: string;
  requirementLabel: string;
  helperText: string;
  image: UploadedImage | null;
  onSelectImage: (image: UploadedImage | null) => void;
  onError: (message: string) => void;
  disabled?: boolean;
  inputId: string;
}

function ImageUploadSlot({
  label,
  requirementLabel,
  helperText,
  image,
  onSelectImage,
  onError,
  disabled,
  inputId,
}: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const parsed = await readImageFile(file);
      onSelectImage(parsed);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not read image.");
    }
  };

  const handleInputChange = async (e: ChangeEvent<HTMLInputElement>) => {
    await handleFiles(e.target.files);
    e.target.value = "";
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    await handleFiles(e.dataTransfer.files);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={inputId} className="text-sm font-semibold text-slate-900">
          {label}
        </label>
        <span className="text-xs text-slate-500">{requirementLabel}</span>
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleInputChange}
        disabled={disabled}
        className="sr-only"
      />

      {image ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="flex items-start gap-3">
            <div className="h-16 w-20 shrink-0 overflow-hidden rounded border border-slate-200 bg-white">
              <img
                src={image.dataUrl}
                alt={image.fileName}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="truncate text-xs font-medium text-slate-900" title={image.fileName}>
                {image.fileName}
              </p>
              <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                {image.width} × {image.height} px · {formatBytes(image.byteSize)}
              </p>
              <div className="flex items-center gap-3 pt-0.5">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={disabled}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 disabled:opacity-50 whitespace-nowrap"
                >
                  Replace
                </button>
                <button
                  type="button"
                  onClick={() => onSelectImage(null)}
                  disabled={disabled}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <X className="h-3 w-3" />
                  Remove
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => !disabled && inputRef.current?.click()}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !disabled) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-4 py-5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
            isDragging
              ? "border-blue-500 bg-blue-50/70"
              : "border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50"
          } ${disabled ? "pointer-events-none opacity-60" : ""}`}
        >
          <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600">
            {inputId === "floor-plan-upload" ? (
              <Upload className="h-4 w-4" />
            ) : (
              <ImageIcon className="h-4 w-4" />
            )}
          </div>
          <p className="text-xs font-medium text-slate-700">
            Drop image here or <span className="text-blue-600">browse</span>
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{helperText}</p>
        </div>
      )}
    </div>
  );
}

export function InputSidebar({
  floorPlan,
  referenceExample,
  instructions,
  selectedModel,
  reasoningDepth,
  isAnalyzing,
  onFloorPlanChange,
  onReferenceExampleChange,
  onInstructionsChange,
  onModelChange,
  onReasoningDepthChange,
  onAnalyze,
  onUploadError,
}: InputSidebarProps) {
  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white lg:w-[360px] lg:border-r lg:border-b-0">
      <div className="flex-1 space-y-5 overflow-y-auto p-5">
        <ImageUploadSlot
          inputId="floor-plan-upload"
          label="Main Floor Plan"
          requirementLabel="Required · PNG, JPG, WEBP"
          helperText="Upload the full exhibition hall layout to scan."
          image={floorPlan}
          onSelectImage={onFloorPlanChange}
          onError={onUploadError}
          disabled={isAnalyzing}
        />

        <div className="border-t border-slate-100 pt-5">
          <ImageUploadSlot
            inputId="reference-example-upload"
            label="Reference Example"
            requirementLabel="Optional · Few-shot guide"
            helperText="Annotated crop showing booth lines and numbers."
            image={referenceExample}
            onSelectImage={onReferenceExampleChange}
            onError={onUploadError}
            disabled={isAnalyzing}
          />
        </div>

        <div className="space-y-2 border-t border-slate-100 pt-5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="custom-instructions"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900"
            >
              <FileText className="h-3.5 w-3.5 text-slate-500" />
              Custom Legend / Instructions
            </label>
            {instructions.trim().length > 0 && (
              <button
                type="button"
                onClick={() => onInstructionsChange("")}
                disabled={isAnalyzing}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 whitespace-nowrap"
              >
                Clear
              </button>
            )}
          </div>
          <textarea
            id="custom-instructions"
            rows={4}
            value={instructions}
            onChange={(e) => onInstructionsChange(e.target.value)}
            disabled={isAnalyzing}
            placeholder="Booths are outlined in red lines. Booth numbers are bold black text like C104. Ignore dimension numbers like 6x4."
            className="w-full resize-y rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none disabled:opacity-60"
          />
          <p className="text-[11px] leading-relaxed text-slate-500">
            Specify boundary colors, label formats, or non-booth symbols to ignore.
          </p>
        </div>

        <div className="space-y-3.5 border-t border-slate-100 pt-5">
          <div className="space-y-1.5">
            <label htmlFor="ai-model-select" className="block text-sm font-semibold text-slate-900">
              AI Model
            </label>
            <select
              id="ai-model-select"
              value={selectedModel}
              onChange={(e) => onModelChange(e.target.value as GeminiModelId)}
              disabled={isAnalyzing}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="gemini-3.8-flash">
                gemini-3.8-flash (Default - Fast Multimodal Reasoning)
              </option>
              <option value="gemini-4-hydrogen">
                gemini-4-hydrogen (Highest Accuracy)
              </option>
              <option value="gemini-3.5-flash-lite">
                gemini-3.5-flash-lite (Lightweight / High Availability)
              </option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="reasoning-depth-select"
              className="block text-sm font-semibold text-slate-900"
            >
              Reasoning Depth
            </label>
            <select
              id="reasoning-depth-select"
              value={reasoningDepth}
              onChange={(e) => onReasoningDepthChange(e.target.value as ReasoningDepth)}
              disabled={
                isAnalyzing ||
                selectedModel === "gemini-3.8-flash" ||
                selectedModel === "gemini-3.5-flash-lite"
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
            >
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
            </select>
            {(selectedModel === "gemini-3.8-flash" ||
              selectedModel === "gemini-3.5-flash-lite") && (
              <p className="text-[11px] leading-relaxed text-slate-500">
                Omitted automatically for {selectedModel} to avoid extra latency.
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-slate-200 bg-slate-50/60 p-4">
        <button
          type="button"
          onClick={onAnalyze}
          disabled={!floorPlan || isAnalyzing}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Analyzing Floor Plan...
            </>
          ) : (
            <>
              <Play className="h-4 w-4 fill-current" />
              Analyze Floor Plan
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
