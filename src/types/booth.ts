export type GeminiModelId =
  | "gemini-4-hydrogen"
  | "gemini-3.8-flash"
  | "gemini-3.5-flash-lite";

export type ReasoningDepth = "LOW" | "MEDIUM" | "HIGH";

export type WorkspaceMode = "view" | "edit";

export type EditTool = "select" | "draw";

export type ActiveRole =
  | "supervisor"
  | "hall_measurement"
  | "overhead_trusses"
  | "electrical"
  | "carpeting"
  | "construction"
  | "lighting"
  | "furniture";

export type TrussAccessMode = "strict" | "open_hall";

export type TrussStatus = "pending" | "danger_zone" | "completed";

export type BinaryStageStatus = "pending" | "completed";

export type ConstructionStageStatus =
  | "pending"
  | "built_missing_graphics"
  | "completed";

export type SequentialTradeKey =
  | "electrical"
  | "carpeting"
  | "construction"
  | "lighting"
  | "furniture";

export type TrackedStageKey = "truss" | SequentialTradeKey;

export interface StageCrewInfo {
  claimedBy?: string;
  completedBy?: string;
}

export type BoothStageCrewMap = Partial<Record<TrackedStageKey, StageCrewInfo>>;

export interface BoothStatus {
  truss: TrussStatus;
  electrical: BinaryStageStatus;
  carpeting: BinaryStageStatus;
  construction: ConstructionStageStatus;
  lighting: BinaryStageStatus;
  furniture: BinaryStageStatus;
  stageCrew?: BoothStageCrewMap;
  hasBlocker: boolean;
  blockerNote: string;
  updatedAt?: string;
}

export interface HallWorkflowState {
  hallMeasurementCompleted: boolean;
  hallMeasurementClaimedBy?: string;
  hallMeasurementCompletedBy?: string;
  trussAccessMode: TrussAccessMode;
}

export interface DetectedBooth {
  booth_number: string;
  box_2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0-1000
  status?: BoothStatus;
}

export interface UploadedImage {
  fileName: string;
  mimeType: string;
  dataUrl: string;
  base64: string;
  width: number;
  height: number;
  byteSize: number;
}

export interface PersistedFloorPlan {
  fileName: string;
  mimeType: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface HallRecord {
  id: string;
  eventId: string;
  eventName?: string;
  eventSubtitle?: string;
  name: string;
  customInstructions: string;
  floorPlan: PersistedFloorPlan | null;
  booths: DetectedBooth[];
  workflow: HallWorkflowState;
  activeModel: string | null;
  activeReasoningDepth: string | null;
  durationMs: number | null;
  hasAnalyzed: boolean;
  updatedAt: string;
}

export interface ExhibitionEventSummary {
  id: string;
  name: string;
  subtitle: string;
  hallCount: number;
  totalBooths: number;
  overallPct: number;
  blockerCount: number;
  dangerZoneCount: number;
}

export interface ExhibitionProjectData {
  version: 3;
  activeEventId?: string;
  eventName?: string;
  eventSubtitle?: string;
  activeHallId: string;
  halls: HallRecord[];
  savedAt: string;
}

export interface HallExportData {
  version: 1 | 2;
  eventId?: string;
  eventName?: string;
  eventSubtitle?: string;
  hallName: string;
  customInstructions?: string;
  savedAt: string;
  floorPlan: PersistedFloorPlan | null;
  booths: DetectedBooth[];
  workflow?: HallWorkflowState;
  activeModel?: string | null;
  activeReasoningDepth?: string | null;
  durationMs?: number | null;
}
