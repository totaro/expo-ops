import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  Eye,
  EyeOff,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Upload,
  Sparkles,
  Loader2,
  PanelRightOpen,
  PanelRightClose,
  Plus,
  MousePointer2,
  Trash2,
  Check,
  Expand,
  Undo2,
  BoxSelect,
  AlertTriangle,
  ShieldAlert,
  Flag,
  Search,
  Users,
  X,
} from "lucide-react";
import type {
  ActiveRole,
  DetectedBooth,
  EditTool,
  HallWorkflowState,
  TrackedStageKey,
  TrussStatus,
  UploadedImage,
  WorkspaceMode,
} from "../types/booth";
import {
  DEFAULT_CREW_PRESETS,
  doesBoothMatchCrew,
  getBoothStatus,
  getBoothVisualState,
  TRACKED_STAGE_KEYS,
  TRACKED_STAGE_LABELS,
} from "../utils/workflow";

export type ViewTool = "inspect" | "zone_select";

interface FloorPlanCanvasProps {
  hallKey?: string;
  floorPlan: UploadedImage | null;
  booths: DetectedBooth[];
  hasAnalyzed: boolean;
  isAnalyzing: boolean;
  loadingText: string;
  elapsedSeconds: number;
  workspaceMode: WorkspaceMode;
  editTool: EditTool;
  viewTool: ViewTool;
  activeRole: ActiveRole;
  activeCrew?: string;
  onlyMyCrewFilter?: boolean;
  crewFilterTarget?: string;
  availableCrews?: string[];
  isReadOnly?: boolean;
  hallWorkflow: HallWorkflowState;
  showOverlay: boolean;
  hoveredIndex: number | null;
  selectedIndex: number | null;
  zoneSelectedIndices: number[];
  autoFocusBoothInput: boolean;
  isDrawerOpen: boolean;
  onToggleOverlay: () => void;
  onEditToolChange: (tool: EditTool) => void;
  onViewToolChange: (tool: ViewTool) => void;
  onHoverBooth: (index: number | null) => void;
  onSelectBooth: (index: number | null) => void;
  onZoneSelectionChange: (indices: number[]) => void;
  onBatchSetTrussStatus: (indices: number[], status: TrussStatus) => void;
  onBatchAssignCrew?: (
    indices: number[],
    stage: TrackedStageKey,
    crewName: string | undefined
  ) => void;
  onUpdateBoothBox: (index: number, box: [number, number, number, number]) => void;
  onUpdateBoothNumber: (index: number, boothNumber: string) => void;
  onAddBooth: (box: [number, number, number, number]) => void;
  onDeleteBooth: (index: number) => void;
  onBatchReplaceBooths: (nextBooths: DetectedBooth[]) => void;
  onAutoFocusHandled: () => void;
  onToggleDrawer: () => void;
  onLoadSample: () => void;
  onTriggerUpload?: () => void;
}

type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

type DragState =
  | {
      kind: "move";
      index: number;
      startX: number;
      startY: number;
      initialBox: [number, number, number, number];
    }
  | {
      kind: "resize";
      index: number;
      handle: ResizeHandle;
      initialBox: [number, number, number, number];
    }
  | {
      kind: "draw";
      startX: number;
      startY: number;
    }
  | {
      kind: "zone_select";
      startX: number;
      startY: number;
      startClientX: number;
      startClientY: number;
      additive: boolean;
      moved: boolean;
    }
  | {
      kind: "pan";
      startClientX: number;
      startClientY: number;
      initialPanX: number;
      initialPanY: number;
      moved: boolean;
    };

interface CameraState {
  zoom: number;
  panX: number;
  panY: number;
}

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 6;
const PAN_CLICK_THRESHOLD = 8;

const BOOTH_PALETTE = [
  { fill: "rgba(37, 99, 235, 0.24)", hoverFill: "rgba(37, 99, 235, 0.42)", stroke: "#2563EB" },
  { fill: "rgba(13, 148, 136, 0.24)", hoverFill: "rgba(13, 148, 136, 0.42)", stroke: "#0D9488" },
  { fill: "rgba(217, 119, 6, 0.24)", hoverFill: "rgba(217, 119, 6, 0.42)", stroke: "#D97706" },
  { fill: "rgba(79, 70, 229, 0.24)", hoverFill: "rgba(79, 70, 229, 0.42)", stroke: "#4F46E5" },
  { fill: "rgba(5, 150, 105, 0.24)", hoverFill: "rgba(5, 150, 105, 0.42)", stroke: "#059669" },
];

const MIN_BOX_SIZE = 6;

function clamp(value: number, min = 0, max = 1000): number {
  return Math.max(min, Math.min(max, value));
}

function getHandleCursor(handle: ResizeHandle): string {
  switch (handle) {
    case "nw":
    case "se":
      return "nwse-resize";
    case "ne":
    case "sw":
      return "nesw-resize";
    case "n":
    case "s":
      return "ns-resize";
    case "e":
    case "w":
      return "ew-resize";
  }
}

export function FloorPlanCanvas({
  hallKey,
  floorPlan,
  booths,
  hasAnalyzed,
  isAnalyzing,
  loadingText,
  elapsedSeconds,
  workspaceMode,
  editTool,
  viewTool,
  activeRole,
  activeCrew = "",
  onlyMyCrewFilter = false,
  crewFilterTarget,
  availableCrews,
  isReadOnly = false,
  hallWorkflow,
  showOverlay,
  hoveredIndex,
  selectedIndex,
  zoneSelectedIndices,
  autoFocusBoothInput,
  isDrawerOpen,
  onToggleOverlay,
  onEditToolChange,
  onViewToolChange,
  onHoverBooth,
  onSelectBooth,
  onZoneSelectionChange,
  onBatchSetTrussStatus,
  onBatchAssignCrew,
  onUpdateBoothBox,
  onUpdateBoothNumber,
  onAddBooth,
  onDeleteBooth,
  onBatchReplaceBooths,
  onAutoFocusHandled,
  onToggleDrawer,
  onLoadSample,
  onTriggerUpload,
}: FloorPlanCanvasProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasBoxRef = useRef<HTMLDivElement>(null);
  const boothInputRef = useRef<HTMLInputElement>(null);
  const searchWrapperRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const drawDraftBoxRef = useRef<[number, number, number, number] | null>(null);
  const marqueeBoxRef = useRef<[number, number, number, number] | null>(null);
  const suppressClickRef = useRef(false);
  const boothsRef = useRef(booths);
  const zoneSelectedRef = useRef(zoneSelectedIndices);
  const cameraRef = useRef<CameraState>({ zoom: 1, panX: 0, panY: 0 });
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    startDist: number;
    startZoom: number;
    startPanX: number;
    startPanY: number;
    startMidX: number;
    startMidY: number;
  } | null>(null);
  const animTimerRef = useRef<number | null>(null);

  useEffect(() => {
    boothsRef.current = booths;
  }, [booths]);

  useEffect(() => {
    zoneSelectedRef.current = zoneSelectedIndices;
  }, [zoneSelectedIndices]);

  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 900,
    height: 640,
  });
  const [camera, setCamera] = useState<CameraState>({ zoom: 1, panX: 0, panY: 0 });
  const [isAnimatingCamera, setIsAnimatingCamera] = useState(false);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [drawDraftBox, setDrawDraftBox] = useState<[number, number, number, number] | null>(
    null
  );
  const [marqueeBox, setMarqueeBox] = useState<[number, number, number, number] | null>(null);
  const [isExpandOpen, setIsExpandOpen] = useState(false);
  const [expandPercent, setExpandPercent] = useState(60);
  const [expandMaxDim, setExpandMaxDim] = useState(80);
  const [preExpandSnapshot, setPreExpandSnapshot] = useState<DetectedBooth[] | null>(null);

  // Quick Booth Search state
  const [boothSearch, setBoothSearch] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  // Supervisor batch crew assignment draft state
  const [assignStage, setAssignStage] = useState<TrackedStageKey>("electrical");
  const [assignCrewDraft, setAssignCrewDraft] = useState<string>(DEFAULT_CREW_PRESETS[0]);
  const [isAssignCustomMode, setIsAssignCustomMode] = useState(false);

  const effectiveCrewOptions = availableCrews && availableCrews.length > 0
    ? availableCrews
    : DEFAULT_CREW_PRESETS;
  const effectiveCrewFilter = (
    crewFilterTarget !== undefined
      ? crewFilterTarget
      : onlyMyCrewFilter && activeRole !== "supervisor" && activeRole !== "hall_measurement"
        ? activeCrew
        : ""
  ).trim();
  const isCrewFilterActiveGlobal =
    workspaceMode !== "edit" &&
    activeRole !== "hall_measurement" &&
    effectiveCrewFilter.length > 0;

  const updateCamera = useCallback((next: CameraState, animate = false) => {
    const clampedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next.zoom));
    const finalCam: CameraState = {
      zoom: Number(clampedZoom.toFixed(4)),
      panX: Math.round(next.panX * 10) / 10,
      panY: Math.round(next.panY * 10) / 10,
    };
    cameraRef.current = finalCam;
    if (animate) {
      setIsAnimatingCamera(true);
      if (animTimerRef.current !== null) window.clearTimeout(animTimerRef.current);
      animTimerRef.current = window.setTimeout(() => {
        setIsAnimatingCamera(false);
        animTimerRef.current = null;
      }, 320);
    } else {
      setIsAnimatingCamera(false);
    }
    setCamera(finalCam);
  }, []);

  useEffect(() => {
    return () => {
      if (animTimerRef.current !== null) window.clearTimeout(animTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchWrapperRef.current &&
        !searchWrapperRef.current.contains(e.target as Node)
      ) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const isEditMode = workspaceMode === "edit";
  const canZoneSelect =
    !isEditMode &&
    !isReadOnly &&
    (activeRole === "overhead_trusses" || activeRole === "supervisor");
  const zoneSelectedSet = useMemo(
    () => new Set(zoneSelectedIndices),
    [zoneSelectedIndices]
  );

  const matchingSmallCount = useMemo(() => {
    const threshold = Math.max(5, Number(expandMaxDim) || 0);
    return booths.filter((b) => {
      const w = b.box_2d[3] - b.box_2d[1];
      const h = b.box_2d[2] - b.box_2d[0];
      return Math.max(w, h) <= threshold;
    }).length;
  }, [booths, expandMaxDim]);

  const handleApplyAutoExpand = () => {
    const pct = Number(expandPercent);
    const threshold = Math.max(5, Number(expandMaxDim) || 0);
    if (!Number.isFinite(pct) || pct === 0) return;

    const factor = Math.max(0.1, 1 + pct / 100);
    setPreExpandSnapshot(booths.map((b) => ({ ...b, box_2d: [...b.box_2d] as [number, number, number, number] })));

    const updated = booths.map((booth) => {
      const [ymin, xmin, ymax, xmax] = booth.box_2d;
      const w = xmax - xmin;
      const h = ymax - ymin;
      if (Math.max(w, h) > threshold) return booth;

      const cx = (xmin + xmax) / 2;
      const cy = (ymin + ymax) / 2;
      const nextHalfW = (w * factor) / 2;
      const nextHalfH = (h * factor) / 2;

      const ny0 = Math.round(clamp(cy - nextHalfH));
      const nx0 = Math.round(clamp(cx - nextHalfW));
      const ny1 = Math.round(clamp(cy + nextHalfH));
      const nx1 = Math.round(clamp(cx + nextHalfW));

      return {
        ...booth,
        box_2d: [
          Math.min(ny0, ny1 - MIN_BOX_SIZE),
          Math.min(nx0, nx1 - MIN_BOX_SIZE),
          Math.max(ny1, ny0 + MIN_BOX_SIZE),
          Math.max(nx1, nx0 + MIN_BOX_SIZE),
        ] as [number, number, number, number],
      };
    });

    onBatchReplaceBooths(updated);
  };

  const handleUndoExpand = () => {
    if (!preExpandSnapshot) return;
    onBatchReplaceBooths(preExpandSnapshot);
    setPreExpandSnapshot(null);
  };

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Reset camera & search when switching halls or loading a new floor plan
  useEffect(() => {
    updateCamera({ zoom: 1, panX: 0, panY: 0 }, false);
    setBoothSearch("");
    setIsSearchOpen(false);
  }, [hallKey, floorPlan?.fileName, floorPlan?.width, floorPlan?.height, updateCamera]);

  // Auto-focus booth_number input when a newly drawn booth is created
  useEffect(() => {
    if (autoFocusBoothInput && isEditMode && selectedIndex !== null && boothInputRef.current) {
      boothInputRef.current.focus();
      boothInputRef.current.select();
      onAutoFocusHandled();
    }
  }, [autoFocusBoothInput, isEditMode, selectedIndex, onAutoFocusHandled]);

  // Smooth mouse wheel & trackpad pinch-zoom centered on the cursor
  useEffect(() => {
    const el = stageRef.current;
    if (!el || !floorPlan) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const dx = mx - rect.width / 2;
      const dy = my - rect.height / 2;

      const prev = cameraRef.current;
      const zoomFactor = e.ctrlKey
        ? Math.exp(-e.deltaY * 0.01)
        : e.deltaY < 0
          ? 1.14
          : 1 / 1.14;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * zoomFactor));
      const scaleRatio = nextZoom / prev.zoom;
      const nextPanX = dx - (dx - prev.panX) * scaleRatio;
      const nextPanY = dy - (dy - prev.panY) * scaleRatio;

      updateCamera({ zoom: nextZoom, panX: nextPanX, panY: nextPanY }, false);
    };

    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [floorPlan, updateCamera]);

  // Escape exits draw mode, clears zone selection, or clears booth selection
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (dragRef.current?.kind === "draw") {
        dragRef.current = null;
        drawDraftBoxRef.current = null;
        setDrawDraftBox(null);
        setIsDragging(false);
      } else if (dragRef.current?.kind === "zone_select") {
        dragRef.current = null;
        marqueeBoxRef.current = null;
        setMarqueeBox(null);
        setIsDragging(false);
      } else if (isEditMode && editTool === "draw") {
        onEditToolChange("select");
      } else if (!isEditMode && zoneSelectedIndices.length > 0) {
        onZoneSelectionChange([]);
      } else if (!isEditMode && viewTool === "zone_select") {
        onViewToolChange("inspect");
      } else if (selectedIndex !== null) {
        onSelectBooth(null);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [
    isEditMode,
    editTool,
    viewTool,
    selectedIndex,
    zoneSelectedIndices.length,
    onEditToolChange,
    onViewToolChange,
    onSelectBooth,
    onZoneSelectionChange,
  ]);

  // Base fitted dimensions at zoom = 1
  const fittedDims = useMemo(() => {
    if (!floorPlan) return { width: 0, height: 0, scale: 1 };

    const padding = 28;
    const availW = Math.max(200, stageSize.width - padding);
    const availH = Math.max(200, stageSize.height - padding);
    const fitScale = Math.min(availW / floorPlan.width, availH / floorPlan.height, 1.5);

    return {
      width: Math.round(floorPlan.width * fitScale),
      height: Math.round(floorPlan.height * fitScale),
      scale: fitScale,
    };
  }, [floorPlan, stageSize]);

  // Search matches for "Find Booth..."
  const searchQuery = boothSearch.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!searchQuery) return [];
    return booths
      .map((booth, index) => ({ booth, index }))
      .filter(({ booth }) => booth.booth_number.toLowerCase().includes(searchQuery))
      .sort((a, b) => {
        const aExact = a.booth.booth_number.toLowerCase() === searchQuery ? 0 : 1;
        const bExact = b.booth.booth_number.toLowerCase() === searchQuery ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        const aStart = a.booth.booth_number.toLowerCase().startsWith(searchQuery) ? 0 : 1;
        const bStart = b.booth.booth_number.toLowerCase().startsWith(searchQuery) ? 0 : 1;
        if (aStart !== bStart) return aStart - bStart;
        return a.booth.booth_number.localeCompare(b.booth.booth_number);
      });
  }, [booths, searchQuery]);

  const searchMatchSet = useMemo(
    () => new Set(searchMatches.map((m) => m.index)),
    [searchMatches]
  );

  const jumpToBooth = useCallback(
    (index: number) => {
      const booth = booths[index];
      if (!booth || !fittedDims.width || !fittedDims.height) return;
      const [ymin, xmin, ymax, xmax] = booth.box_2d;
      const cxNorm = (xmin + xmax) / 2;
      const cyNorm = (ymin + ymax) / 2;
      const boothWpx = ((xmax - xmin) / 1000) * fittedDims.width;
      const boothHpx = ((ymax - ymin) / 1000) * fittedDims.height;

      const desiredZoomByW = (stageSize.width * 0.22) / Math.max(18, boothWpx);
      const desiredZoomByH = (stageSize.height * 0.22) / Math.max(18, boothHpx);
      const targetZoom = Math.max(
        2,
        Math.min(4.2, Math.min(desiredZoomByW, desiredZoomByH))
      );

      const offsetFromCenterX = (cxNorm / 1000 - 0.5) * fittedDims.width;
      const offsetFromCenterY = (cyNorm / 1000 - 0.5) * fittedDims.height;

      updateCamera(
        {
          zoom: targetZoom,
          panX: -offsetFromCenterX * targetZoom,
          panY: -offsetFromCenterY * targetZoom,
        },
        true
      );
      setIsSearchOpen(false);
      onSelectBooth(index);
    },
    [booths, fittedDims, stageSize, updateCamera, onSelectBooth]
  );

  const clientToNormalized = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: clamp(((clientX - rect.left) / rect.width) * 1000),
      y: clamp(((clientY - rect.top) / rect.height) * 1000),
    };
  };

  // Global pointer tracking for smooth pan, pinch-zoom, move, resize, draw, and zone-select
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      // Update active pointer map for two-finger touch pinch-to-zoom
      if (activePointersRef.current.has(e.pointerId)) {
        activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (pinchStateRef.current && activePointersRef.current.size >= 2) {
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const pinch = pinchStateRef.current;
        const stageRect = stageRef.current?.getBoundingClientRect();
        if (stageRect && pinch.startDist > 0) {
          const ratio = dist / pinch.startDist;
          const nextZoom = Math.max(
            MIN_ZOOM,
            Math.min(MAX_ZOOM, pinch.startZoom * ratio)
          );
          const actualRatio = nextZoom / pinch.startZoom;
          const startDx = pinch.startMidX - (stageRect.left + stageRect.width / 2);
          const startDy = pinch.startMidY - (stageRect.top + stageRect.height / 2);
          const midDeltaX = midX - pinch.startMidX;
          const midDeltaY = midY - pinch.startMidY;

          const nextPanX =
            startDx - (startDx - pinch.startPanX) * actualRatio + midDeltaX;
          const nextPanY =
            startDy - (startDy - pinch.startPanY) * actualRatio + midDeltaY;

          updateCamera({ zoom: nextZoom, panX: nextPanX, panY: nextPanY }, false);
        }
        return;
      }

      const drag = dragRef.current;
      if (!drag) return;

      if (drag.kind === "pan") {
        const dx = e.clientX - drag.startClientX;
        const dy = e.clientY - drag.startClientY;
        if (!drag.moved && Math.hypot(dx, dy) < PAN_CLICK_THRESHOLD) return;
        if (!drag.moved) {
          drag.moved = true;
          setIsDragging(true);
        }
        updateCamera(
          {
            zoom: cameraRef.current.zoom,
            panX: drag.initialPanX + dx,
            panY: drag.initialPanY + dy,
          },
          false
        );
        return;
      }

      const pt = clientToNormalized(e.clientX, e.clientY);

      if (drag.kind === "move") {
        const dx = pt.x - drag.startX;
        const dy = pt.y - drag.startY;
        const [iy0, ix0, iy1, ix1] = drag.initialBox;
        const h = iy1 - iy0;
        const w = ix1 - ix0;

        let ymin = iy0 + dy;
        let xmin = ix0 + dx;

        if (ymin < 0) ymin = 0;
        if (xmin < 0) xmin = 0;
        if (ymin + h > 1000) ymin = 1000 - h;
        if (xmin + w > 1000) xmin = 1000 - w;

        const nextBox: [number, number, number, number] = [
          Math.round(ymin),
          Math.round(xmin),
          Math.round(ymin + h),
          Math.round(xmin + w),
        ];
        onUpdateBoothBox(drag.index, nextBox);
      } else if (drag.kind === "resize") {
        let [ymin, xmin, ymax, xmax] = drag.initialBox;
        const h = drag.handle;

        if (h.includes("n")) ymin = Math.min(pt.y, ymax - MIN_BOX_SIZE);
        if (h.includes("s")) ymax = Math.max(pt.y, ymin + MIN_BOX_SIZE);
        if (h.includes("w")) xmin = Math.min(pt.x, xmax - MIN_BOX_SIZE);
        if (h.includes("e")) xmax = Math.max(pt.x, xmin + MIN_BOX_SIZE);

        onUpdateBoothBox(drag.index, [
          Math.round(clamp(ymin)),
          Math.round(clamp(xmin)),
          Math.round(clamp(ymax)),
          Math.round(clamp(xmax)),
        ]);
      } else if (drag.kind === "draw") {
        const ymin = Math.min(drag.startY, pt.y);
        const xmin = Math.min(drag.startX, pt.x);
        const ymax = Math.max(drag.startY, pt.y);
        const xmax = Math.max(drag.startX, pt.x);
        const nextDraft: [number, number, number, number] = [
          Math.round(ymin),
          Math.round(xmin),
          Math.round(ymax),
          Math.round(xmax),
        ];
        drawDraftBoxRef.current = nextDraft;
        setDrawDraftBox(nextDraft);
      } else if (drag.kind === "zone_select") {
        const dist = Math.hypot(
          e.clientX - drag.startClientX,
          e.clientY - drag.startClientY
        );
        if (!drag.moved && dist < 6) return;
        drag.moved = true;
        setIsDragging(true);
        const ymin = Math.min(drag.startY, pt.y);
        const xmin = Math.min(drag.startX, pt.x);
        const ymax = Math.max(drag.startY, pt.y);
        const xmax = Math.max(drag.startX, pt.x);
        const nextMarquee: [number, number, number, number] = [
          Math.round(ymin),
          Math.round(xmin),
          Math.round(ymax),
          Math.round(xmax),
        ];
        marqueeBoxRef.current = nextMarquee;
        setMarqueeBox(nextMarquee);
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      activePointersRef.current.delete(e.pointerId);

      if (pinchStateRef.current) {
        if (activePointersRef.current.size < 2) {
          pinchStateRef.current = null;
          setIsDragging(false);
          suppressClickRef.current = true;
          window.setTimeout(() => {
            suppressClickRef.current = false;
          }, 80);
        }
        return;
      }

      const drag = dragRef.current;
      if (!drag) return;

      if (drag.kind === "pan") {
        if (drag.moved) {
          suppressClickRef.current = true;
          window.setTimeout(() => {
            suppressClickRef.current = false;
          }, 60);
        }
      } else if (drag.kind === "draw" && drawDraftBoxRef.current) {
        const [ymin, xmin, ymax, xmax] = drawDraftBoxRef.current;
        if (ymax - ymin >= MIN_BOX_SIZE && xmax - xmin >= MIN_BOX_SIZE) {
          onAddBooth([ymin, xmin, ymax, xmax]);
        }
        drawDraftBoxRef.current = null;
        setDrawDraftBox(null);
      } else if (drag.kind === "zone_select") {
        if (drag.moved && marqueeBoxRef.current) {
          const [my0, mx0, my1, mx1] = marqueeBoxRef.current;
          const hits: number[] = [];
          boothsRef.current.forEach((booth, idx) => {
            const [by0, bx0, by1, bx1] = booth.box_2d;
            const overlaps = !(bx1 < mx0 || bx0 > mx1 || by1 < my0 || by0 > my1);
            if (overlaps) hits.push(idx);
          });
          if (drag.additive) {
            const merged = new Set([...zoneSelectedRef.current, ...hits]);
            onZoneSelectionChange(Array.from(merged).sort((a, b) => a - b));
          } else {
            onZoneSelectionChange(hits);
          }
          if (hits.length > 0) {
            onSelectBooth(null);
          }
          suppressClickRef.current = true;
          window.setTimeout(() => {
            suppressClickRef.current = false;
          }, 60);
        }
        marqueeBoxRef.current = null;
        setMarqueeBox(null);
      }

      dragRef.current = null;
      setIsDragging(false);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [onAddBooth, onSelectBooth, onUpdateBoothBox, onZoneSelectionChange, updateCamera]);

  const activeBoothIndex = hoveredIndex ?? selectedIndex;
  const activeBooth = activeBoothIndex !== null ? booths[activeBoothIndex] ?? null : null;
  const activeBoothVisual = useMemo(() => {
    if (!activeBooth || isEditMode) return null;
    return getBoothVisualState(activeBooth, activeRole, hallWorkflow);
  }, [activeBooth, activeRole, hallWorkflow, isEditMode]);
  const selectedBooth = selectedIndex !== null ? booths[selectedIndex] ?? null : null;

  const handleZoomIn = () => {
    updateCamera(
      {
        ...cameraRef.current,
        zoom: Math.min(MAX_ZOOM, cameraRef.current.zoom * 1.28),
      },
      true
    );
  };

  const handleZoomOut = () => {
    updateCamera(
      {
        ...cameraRef.current,
        zoom: Math.max(MIN_ZOOM, cameraRef.current.zoom / 1.28),
      },
      true
    );
  };

  const handleResetView = () => {
    updateCamera({ zoom: 1, panX: 0, panY: 0 }, true);
  };

  const handleActualSize = () => {
    if (!fittedDims.scale) return;
    const actualZoom = Math.max(
      MIN_ZOOM,
      Math.min(MAX_ZOOM, 1 / fittedDims.scale)
    );
    updateCamera({ zoom: actualZoom, panX: 0, panY: 0 }, true);
  };

  const beginTouchPinchIfReady = () => {
    if (activePointersRef.current.size < 2) return false;
    const pts = Array.from(activePointersRef.current.values());
    const startDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    if (startDist < 8) return false;
    dragRef.current = null;
    drawDraftBoxRef.current = null;
    marqueeBoxRef.current = null;
    setDrawDraftBox(null);
    setMarqueeBox(null);
    pinchStateRef.current = {
      startDist,
      startZoom: cameraRef.current.zoom,
      startPanX: cameraRef.current.panX,
      startPanY: cameraRef.current.panY,
      startMidX: (pts[0].x + pts[1].x) / 2,
      startMidY: (pts[0].y + pts[1].y) / 2,
    };
    setIsDragging(true);
    return true;
  };

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!floorPlan) return;
    if (e.pointerType === "touch") {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (beginTouchPinchIfReady()) {
        e.preventDefault();
        return;
      }
    }

    // Middle mouse button pans anytime
    if (e.button === 1) {
      e.preventDefault();
      dragRef.current = {
        kind: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        initialPanX: cameraRef.current.panX,
        initialPanY: cameraRef.current.panY,
        moved: false,
      };
      return;
    }

    if (e.button !== 0) return;

    // Only start pan from stage backdrop if not interacting with toolbar/floating buttons
    if (e.target === stageRef.current) {
      dragRef.current = {
        kind: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        initialPanX: cameraRef.current.panX,
        initialPanY: cameraRef.current.panY,
        moved: false,
      };
    }
  };

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (beginTouchPinchIfReady()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }

    // Middle mouse pans anytime
    if (e.button === 1) {
      e.preventDefault();
      e.stopPropagation();
      dragRef.current = {
        kind: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        initialPanX: cameraRef.current.panX,
        initialPanY: cameraRef.current.panY,
        moved: false,
      };
      return;
    }

    if (e.button !== 0) return;
    const pt = clientToNormalized(e.clientX, e.clientY);

    if (isEditMode && editTool === "draw") {
      e.preventDefault();
      e.stopPropagation();
      dragRef.current = {
        kind: "draw",
        startX: pt.x,
        startY: pt.y,
      };
      const initialDraft: [number, number, number, number] = [
        Math.round(pt.y),
        Math.round(pt.x),
        Math.round(pt.y),
        Math.round(pt.x),
      ];
      drawDraftBoxRef.current = initialDraft;
      setDrawDraftBox(initialDraft);
      setIsDragging(true);
      onSelectBooth(null);
      return;
    }

    // Explicit Zone Select tool (or Shift+drag shortcut) for Overhead Trusses / Supervisor
    if (
      canZoneSelect &&
      showOverlay &&
      booths.length > 0 &&
      (viewTool === "zone_select" || e.shiftKey)
    ) {
      e.preventDefault();
      e.stopPropagation();
      dragRef.current = {
        kind: "zone_select",
        startX: pt.x,
        startY: pt.y,
        startClientX: e.clientX,
        startClientY: e.clientY,
        additive: e.shiftKey,
        moved: false,
      };
      return;
    }

    // Default smooth click-and-drag / touch panning in View Mode (and on empty canvas in Edit Mode)
    if (!isEditMode || editTool === "select") {
      dragRef.current = {
        kind: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        initialPanX: cameraRef.current.panX,
        initialPanY: cameraRef.current.panY,
        moved: false,
      };
    }
  };

  const startMove = (e: ReactPointerEvent<SVGRectElement>, index: number) => {
    if (!isEditMode || editTool !== "select" || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = clientToNormalized(e.clientX, e.clientY);
    const booth = booths[index];
    if (!booth) return;
    onSelectBooth(index);
    dragRef.current = {
      kind: "move",
      index,
      startX: pt.x,
      startY: pt.y,
      initialBox: [...booth.box_2d] as [number, number, number, number],
    };
    setIsDragging(true);
  };

  const startResize = (
    e: ReactPointerEvent<HTMLDivElement>,
    index: number,
    handle: ResizeHandle
  ) => {
    if (!isEditMode || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const booth = booths[index];
    if (!booth) return;
    dragRef.current = {
      kind: "resize",
      index,
      handle,
      initialBox: [...booth.box_2d] as [number, number, number, number],
    };
    setIsDragging(true);
  };

  // Compensate text horizontal scale so SVG text stays crisp in non-square aspect ratios
  const textXScale =
    fittedDims.width > 0 && fittedDims.height > 0
      ? fittedDims.height / fittedDims.width
      : 1;

  // Floating editor placement relative to selected booth
  const floatingEditorPosition = useMemo(() => {
    if (!selectedBooth || !isEditMode) return null;
    const [ymin, xmin, ymax, xmax] = selectedBooth.box_2d;
    const centerXPercent = ((xmin + xmax) / 2) / 10;
    const clampedLeftPercent = Math.max(12, Math.min(88, centerXPercent));
    const showBelow = ymin < 140;
    return {
      left: `${clampedLeftPercent}%`,
      top: showBelow ? `${ymax / 10}%` : `${ymin / 10}%`,
      transform: showBelow ? "translate(-50%, 12px)" : "translate(-50%, calc(-100% - 12px))",
    };
  }, [selectedBooth, isEditMode]);

  const resizeHandles: Array<{
    handle: ResizeHandle;
    style: { left: string; top: string };
  }> = selectedBooth
    ? [
        { handle: "nw", style: { left: "0%", top: "0%" } },
        { handle: "n", style: { left: "50%", top: "0%" } },
        { handle: "ne", style: { left: "100%", top: "0%" } },
        { handle: "e", style: { left: "100%", top: "50%" } },
        { handle: "se", style: { left: "100%", top: "100%" } },
        { handle: "s", style: { left: "50%", top: "100%" } },
        { handle: "sw", style: { left: "0%", top: "100%" } },
        { handle: "w", style: { left: "0%", top: "50%" } },
      ]
    : [];

  return (
    <section className="relative flex min-h-[60vh] min-w-0 flex-1 flex-col bg-slate-100/80 lg:min-h-0">
      {/* Canvas Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:gap-3 sm:px-4 sm:py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={showOverlay}
            onClick={onToggleOverlay}
            disabled={!floorPlan}
            className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {showOverlay ? (
              <Eye className="h-3.5 w-3.5 text-blue-600" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-slate-400" />
            )}
            <span>{showOverlay ? "Overlay Visible" : "Overlay Hidden"}</span>
            <span
              className={`ml-1 inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                showOverlay ? "bg-blue-600" : "bg-slate-300"
              }`}
            >
              <span
                className={`h-3 w-3 rounded-full bg-white transition-transform ${
                  showOverlay ? "translate-x-3" : "translate-x-0"
                }`}
              />
            </span>
          </button>

          {isEditMode && floorPlan && (
            <div className="relative flex items-center gap-2">
              <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => onEditToolChange("select")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    editTool === "select"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <MousePointer2 className="h-3.5 w-3.5" />
                  Select / Move
                </button>
                <button
                  type="button"
                  onClick={() => onEditToolChange("draw")}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    editTool === "draw"
                      ? "bg-blue-600 text-white shadow-xs"
                      : "text-blue-700 hover:bg-blue-50"
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Draw Booth
                </button>
              </div>

              {booths.length > 0 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsExpandOpen((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isExpandOpen
                        ? "border-blue-300 bg-blue-50 text-blue-700"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <Expand className="h-3.5 w-3.5" />
                    Auto-Expand Small Boxes
                  </button>

                  {isExpandOpen && (
                    <div className="absolute top-full left-0 z-40 mt-2 w-72 rounded-lg border border-slate-200 bg-white p-3.5 shadow-lg">
                      <div className="space-y-3">
                        <div>
                          <p className="text-xs font-semibold text-slate-900">
                            Auto-Expand Small Boxes
                          </p>
                          <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                            Grow tiny text-sized boxes around their center.
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-slate-600">
                              Expand by (%)
                            </span>
                            <input
                              type="number"
                              min={5}
                              max={400}
                              step={5}
                              value={expandPercent}
                              onChange={(e) => setExpandPercent(Number(e.target.value))}
                              className="w-full rounded border border-slate-300 bg-slate-50 px-2 py-1 font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:bg-white focus:outline-none"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-slate-600">
                              Max size (0–1000)
                            </span>
                            <input
                              type="number"
                              min={10}
                              max={500}
                              step={5}
                              value={expandMaxDim}
                              onChange={(e) => setExpandMaxDim(Number(e.target.value))}
                              className="w-full rounded border border-slate-300 bg-slate-50 px-2 py-1 font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:bg-white focus:outline-none"
                            />
                          </label>
                        </div>

                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={handleApplyAutoExpand}
                            disabled={matchingSmallCount === 0}
                            className="flex-1 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap"
                          >
                            Apply ({matchingSmallCount})
                          </button>
                          {preExpandSnapshot && (
                            <button
                              type="button"
                              onClick={handleUndoExpand}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Undo2 className="h-3.5 w-3.5" />
                              Undo
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {canZoneSelect && floorPlan && booths.length > 0 && (
            <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => onViewToolChange("inspect")}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  viewTool === "inspect"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <MousePointer2 className="h-3.5 w-3.5" />
                Inspect
              </button>
              <button
                type="button"
                onClick={() => onViewToolChange("zone_select")}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  viewTool === "zone_select"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-blue-700 hover:bg-blue-50"
                }`}
              >
                <BoxSelect className="h-3.5 w-3.5" />
                Zone Select
              </button>
            </div>
          )}

          {floorPlan && !isEditMode && (
            <div className="hidden items-center gap-2 text-xs text-slate-500 xl:flex tabular-nums">
              <span className="max-w-[160px] truncate font-medium text-slate-700">
                {floorPlan.fileName}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {floorPlan.width} × {floorPlan.height}
              </span>
              {(hasAnalyzed || booths.length > 0) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-900">
                    {booths.length} {booths.length === 1 ? "booth" : "booths"}
                  </span>
                </>
              )}
            </div>
          )}

          {canZoneSelect && floorPlan && viewTool === "zone_select" && (
            <span className="text-xs font-medium text-blue-700 whitespace-nowrap">
              {activeRole === "supervisor"
                ? "Drag across booths to set trusses or assign a crew"
                : "Drag across booths to set zone truss status"}
            </span>
          )}

          {isEditMode && floorPlan && editTool === "draw" && (
            <span className="text-xs font-medium text-blue-700 whitespace-nowrap">
              Click and drag to draw a booth
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {/* Quick Find Booth Search */}
          {floorPlan && booths.length > 0 && (
            <div ref={searchWrapperRef} className="relative">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={boothSearch}
                  onFocus={() => setIsSearchOpen(true)}
                  onChange={(e) => {
                    setBoothSearch(e.target.value);
                    setIsSearchOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && searchMatches.length > 0) {
                      e.preventDefault();
                      jumpToBooth(searchMatches[0].index);
                    } else if (e.key === "Escape") {
                      setIsSearchOpen(false);
                    }
                  }}
                  placeholder="Find Booth..."
                  aria-label="Find Booth"
                  className="w-32 rounded-md border border-slate-200 bg-slate-50 py-1 pr-7 pl-8 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none sm:w-44"
                />
                {boothSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setBoothSearch("");
                      setIsSearchOpen(false);
                    }}
                    aria-label="Clear search"
                    className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {isSearchOpen && searchQuery.length > 0 && (
                <div className="absolute top-full left-0 z-50 mt-1.5 w-60 max-w-[calc(100vw-24px)] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg sm:left-auto sm:right-0">
                  {searchMatches.length === 0 ? (
                    <p className="px-3 py-2.5 text-xs text-slate-500">
                      No booth matching "{boothSearch}"
                    </p>
                  ) : (
                    <div className="max-h-60 overflow-y-auto py-1">
                      {searchMatches.slice(0, 10).map(({ booth, index }) => {
                        const visual = getBoothVisualState(
                          booth,
                          activeRole,
                          hallWorkflow
                        );
                        return (
                          <button
                            key={`find-${index}`}
                            type="button"
                            onClick={() => jumpToBooth(index)}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-blue-50"
                          >
                            <span className="font-mono font-bold text-slate-900">
                              {booth.booth_number}
                            </span>
                            <span className="truncate text-[11px] text-slate-500">
                              {visual.statusLabel}
                            </span>
                          </button>
                        );
                      })}
                      {searchMatches.length > 10 && (
                        <p className="border-t border-slate-100 px-3 py-1.5 text-[10px] text-slate-400 tabular-nums">
                          +{searchMatches.length - 10} more matches
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {floorPlan && (
            <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={handleZoomOut}
                title="Zoom Out"
                className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                className={`rounded px-2 py-1 text-xs font-medium tabular-nums whitespace-nowrap ${
                  Math.abs(camera.zoom - 1) < 0.02 &&
                  Math.abs(camera.panX) < 2 &&
                  Math.abs(camera.panY) < 2
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Fit
              </button>
              <button
                type="button"
                onClick={handleActualSize}
                title="Zoom to 100% pixel scale"
                className="rounded px-2 py-1 text-xs font-medium text-slate-600 tabular-nums hover:text-slate-900 whitespace-nowrap"
              >
                {Math.round(camera.zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={handleZoomIn}
                title="Zoom In"
                className="rounded p-1 text-slate-600 hover:bg-white hover:text-slate-900"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleDrawer}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {isDrawerOpen ? (
              <PanelRightClose className="h-3.5 w-3.5 text-slate-500" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5 text-slate-500" />
            )}
            <span>{isDrawerOpen ? "Hide Inspector" : "Show Inspector"}</span>
            {(hasAnalyzed || booths.length > 0) && (
              <span className="font-mono text-[11px] font-semibold text-blue-600 tabular-nums">
                ({booths.length})
              </span>
            )}
          </button>
        </div>

        {/* Compact Map Color Legend Strip */}
        {floorPlan && (
          <div
            role="note"
            aria-label="Map color legend"
            className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2 text-[11px] font-medium text-slate-600"
          >
            {activeRole === "supervisor" ? (
              <>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-amber-600 bg-amber-400"
                  />
                  <span>Not Started</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-blue-700 bg-blue-500"
                  />
                  <span>In Progress</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-[2px] border-[1.5px] border-dashed border-emerald-700 bg-emerald-400/50"
                  />
                  <span>Graphics Pending</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-emerald-700 bg-emerald-500"
                  />
                  <span>Completed</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-red-700 bg-red-500"
                  />
                  <span>Blocked / Danger</span>
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-slate-500 bg-slate-400"
                  />
                  <span>Locked</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-amber-600 bg-amber-400"
                  />
                  <span>Ready</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-blue-700 bg-blue-500"
                  />
                  <span>Claimed / Active</span>
                </span>
                <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full border border-emerald-700 bg-emerald-500"
                    />
                    <span>Completed</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-normal text-slate-500 whitespace-nowrap">
                    (
                    <span
                      aria-hidden="true"
                      className="inline-block h-2 w-2 shrink-0 rounded-[2px] border-[1.5px] border-dashed border-emerald-700 bg-emerald-400/50"
                    />
                    dashed = Graphics Pending)
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-red-700 bg-red-500"
                  />
                  <span>Blocked / Danger</span>
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Main Viewport Stage */}
      <div
        ref={stageRef}
        style={{ touchAction: floorPlan ? "none" : "auto" }}
        onPointerDown={handleStagePointerDown}
        className={`relative flex flex-1 select-none items-center justify-center overflow-hidden p-4 ${
          floorPlan
            ? isDragging && dragRef.current?.kind === "pan"
              ? "cursor-grabbing"
              : !isEditMode && !(canZoneSelect && viewTool === "zone_select")
                ? "cursor-grab"
                : ""
            : ""
        }`}
        onMouseLeave={() => {
          onHoverBooth(null);
          setPointerPos(null);
        }}
        onClick={(e) => {
          if (suppressClickRef.current) return;
          if (e.target === stageRef.current && selectedIndex !== null && editTool === "select") {
            onSelectBooth(null);
          }
        }}
      >
        {!floorPlan ? (
          <div className="max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center">
            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
              <Maximize2 className="h-5 w-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              {isReadOnly
                ? "No floor plan loaded for this hall"
                : "Upload a floor plan to begin verification"}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {isReadOnly
                ? "Switch to an existing hall or unlock Supervisor (Full Admin) mode to upload a floor plan."
                : "Add an exhibition hall floor plan image in Setup & AI, import a saved Hall JSON layout, or load the sample hall."}
            </p>
            {!isReadOnly && (
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    if (onTriggerUpload) {
                      onTriggerUpload();
                    } else {
                      document.getElementById("floor-plan-upload")?.click();
                    }
                  }}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload Floor Plan
                </button>
                <button
                  type="button"
                  onClick={onLoadSample}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                  Load Sample Floor Plan
                </button>
              </div>
            )}
          </div>
        ) : (
          <div
            ref={canvasBoxRef}
            style={{
              width: `${fittedDims.width}px`,
              height: `${fittedDims.height}px`,
              transform: `translate3d(${camera.panX}px, ${camera.panY}px, 0) scale(${camera.zoom})`,
              transformOrigin: "center center",
              touchAction: "none",
            }}
            className={`relative shrink-0 rounded border bg-white shadow-sm ${
              isAnimatingCamera ? "transition-transform duration-300 ease-out" : ""
            } ${
              isEditMode
                ? editTool === "draw"
                  ? "cursor-crosshair border-blue-500"
                  : "border-blue-400"
                : canZoneSelect && viewTool === "zone_select"
                  ? "cursor-crosshair border-blue-400"
                  : "border-slate-300"
            }`}
            onPointerDown={handleCanvasPointerDown}
            onMouseMove={(e) => {
              const rect = stageRef.current?.getBoundingClientRect();
              if (!rect) return;
              setPointerPos({
                x: e.clientX - rect.left,
                y: e.clientY - rect.top,
              });
            }}
            onClick={(e) => {
              if (suppressClickRef.current) return;
              if (e.target === e.currentTarget && editTool === "select") {
                onSelectBooth(null);
              }
            }}
          >
            <img
              src={floorPlan.dataUrl}
              alt={floorPlan.fileName}
              referrerPolicy="no-referrer"
              draggable={false}
              className="pointer-events-none block h-full w-full select-none rounded"
            />

            {showOverlay && (booths.length > 0 || drawDraftBox || marqueeBox) && (
              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                className={`absolute inset-0 h-full w-full ${
                  isEditMode && editTool === "draw" ? "pointer-events-none" : ""
                }`}
                aria-label="Detected exhibition booths overlay"
                onClick={(e) => {
                  if (suppressClickRef.current) return;
                  if (e.target === e.currentTarget && editTool === "select") {
                    onSelectBooth(null);
                  }
                }}
              >
                {booths.map((booth, index) => {
                  const [ymin, xmin, ymax, xmax] = booth.box_2d;
                  const width = Math.max(1, xmax - xmin);
                  const height = Math.max(1, ymax - ymin);
                  const cx = xmin + width / 2;
                  const cy = ymin + height / 2;

                  const editPalette = BOOTH_PALETTE[index % BOOTH_PALETTE.length];
                  const visual = isEditMode
                    ? null
                    : getBoothVisualState(booth, activeRole, hallWorkflow);

                  const isSelected = selectedIndex === index;
                  const isZoneSelected = !isEditMode && zoneSelectedSet.has(index);
                  const isSearchActive = searchQuery.length > 0;
                  const isSearchMatch = isSearchActive && searchMatchSet.has(index);
                  const isCrewFilterActive = isCrewFilterActiveGlobal;
                  const isCrewMatch =
                    isCrewFilterActive &&
                    doesBoothMatchCrew(booth, activeRole, effectiveCrewFilter);
                  const isActive =
                    hoveredIndex === index ||
                    isSelected ||
                    isZoneSelected ||
                    isSearchMatch ||
                    isCrewMatch;

                  const fill = isEditMode
                    ? isSelected
                      ? "rgba(37, 99, 235, 0.30)"
                      : isActive
                        ? editPalette.hoverFill
                        : editPalette.fill
                    : isActive
                      ? visual!.hoverFill
                      : visual!.fill;

                  const stroke = isSearchMatch
                    ? "#2563EB"
                    : isZoneSelected
                      ? "#1D4ED8"
                      : isSelected
                        ? "#0F172A"
                        : isCrewMatch
                          ? "#1D4ED8"
                          : isEditMode
                            ? editPalette.stroke
                            : visual!.stroke;

                  const strokeWidth = isSearchMatch
                    ? 3.5
                    : isZoneSelected
                      ? 3
                      : isSelected
                        ? 2.5
                        : isCrewMatch
                          ? 2.5
                          : isActive
                            ? 2
                            : 1.5;
                  const strokeDasharray = isEditMode ? undefined : visual?.strokeDasharray;
                  const dimmedBySearch = isSearchActive && !isSearchMatch && !isSelected;
                  const dimmedByCrew = isCrewFilterActive && !isCrewMatch && !isSelected;
                  const dimmedOpacity = dimmedBySearch ? 0.22 : dimmedByCrew ? 0.16 : 1;

                  const pixelW = (width / 1000) * fittedDims.width;
                  const pixelH = (height / 1000) * fittedDims.height;
                  const minPixelDim = Math.min(pixelW, pixelH);
                  const desiredSvgFontSize = Math.max(
                    9,
                    Math.min(26, minPixelDim * 0.34 * (1000 / Math.max(1, fittedDims.height)))
                  );

                  return (
                    <g
                      key={`booth-${index}`}
                      opacity={dimmedOpacity}
                      className={
                        isEditMode && editTool === "select"
                          ? isSelected
                            ? "cursor-move"
                            : "cursor-pointer"
                          : canZoneSelect && viewTool === "zone_select"
                            ? "cursor-crosshair"
                            : "cursor-pointer"
                      }
                      onMouseEnter={() => {
                        if (!isDragging) onHoverBooth(index);
                      }}
                      onMouseLeave={() => {
                        if (!isDragging) onHoverBooth(null);
                      }}
                      onClick={(e) => {
                        if (suppressClickRef.current) return;
                        e.stopPropagation();
                        if (isEditMode && editTool === "draw") return;
                        if (canZoneSelect && viewTool === "zone_select") {
                          const exists = zoneSelectedSet.has(index);
                          const next = exists
                            ? zoneSelectedIndices.filter((i) => i !== index)
                            : [...zoneSelectedIndices, index].sort((a, b) => a - b);
                          onZoneSelectionChange(next);
                          return;
                        }
                        onSelectBooth(index);
                      }}
                    >
                      <rect
                        x={xmin}
                        y={ymin}
                        width={width}
                        height={height}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={strokeWidth}
                        strokeDasharray={strokeDasharray}
                        vectorEffect="non-scaling-stroke"
                        style={{
                          touchAction:
                            (isEditMode && editTool === "select") ||
                            (canZoneSelect && viewTool === "zone_select")
                              ? "none"
                              : "auto",
                        }}
                        onPointerDown={(e) => startMove(e, index)}
                      />
                      <g transform={`translate(${cx}, ${cy}) scale(${textXScale}, 1)`}>
                        <text
                          x={0}
                          y={0}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#0F172A"
                          stroke="#FFFFFF"
                          strokeWidth={3}
                          paintOrder="stroke"
                          fontSize={desiredSvgFontSize}
                          fontWeight={700}
                          fontFamily="JetBrains Mono, monospace"
                          style={{ pointerEvents: "none", userSelect: "none" }}
                        >
                          {booth.booth_number}
                        </text>
                      </g>
                    </g>
                  );
                })}

                {drawDraftBox && (
                  <rect
                    x={drawDraftBox[1]}
                    y={drawDraftBox[0]}
                    width={Math.max(1, drawDraftBox[3] - drawDraftBox[1])}
                    height={Math.max(1, drawDraftBox[2] - drawDraftBox[0])}
                    fill="rgba(37, 99, 235, 0.22)"
                    stroke="#2563EB"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                    vectorEffect="non-scaling-stroke"
                    style={{ pointerEvents: "none" }}
                  />
                )}

                {marqueeBox && (
                  <rect
                    x={marqueeBox[1]}
                    y={marqueeBox[0]}
                    width={Math.max(1, marqueeBox[3] - marqueeBox[1])}
                    height={Math.max(1, marqueeBox[2] - marqueeBox[0])}
                    fill="rgba(37, 99, 235, 0.16)"
                    stroke="#1D4ED8"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    vectorEffect="non-scaling-stroke"
                    style={{ pointerEvents: "none" }}
                  />
                )}
              </svg>
            )}

            {/* Crisp Screen-Space Status Badges & Crew Tags in View Mode */}
            {showOverlay && !isEditMode && booths.length > 0 && (
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                {booths.map((booth, index) => {
                  const visual = getBoothVisualState(booth, activeRole, hallWorkflow);
                  const showDanger = visual.isDangerZone;
                  const showBlocker = !showDanger && visual.hasBlocker;
                  const showOpenHall = visual.openHallWarning;
                  const showCrewTag =
                    Boolean(visual.claimedBy) &&
                    !showDanger &&
                    !showBlocker &&
                    visual.category === "in_progress";
                  if (!showDanger && !showBlocker && !showOpenHall && !showCrewTag) {
                    return null;
                  }

                  const [ymin, xmin, ymax, xmax] = booth.box_2d;
                  const width = ((xmax - xmin) / 1000) * fittedDims.width;
                  const height = ((ymax - ymin) / 1000) * fittedDims.height;

                  const isCrewFilterActive = isCrewFilterActiveGlobal;
                  const isCrewMatch =
                    isCrewFilterActive &&
                    doesBoothMatchCrew(booth, activeRole, effectiveCrewFilter);
                  const badgeOpacity =
                    isCrewFilterActive && !isCrewMatch && selectedIndex !== index
                      ? 0.2
                      : 1;

                  return (
                    <div key={`badge-wrap-${index}`} style={{ opacity: badgeOpacity }}>
                      {(showDanger || showBlocker || showOpenHall) &&
                        width >= 18 &&
                        height >= 18 && (
                          <div
                            style={{
                              left: `${xmax / 10}%`,
                              top: `${ymin / 10}%`,
                            }}
                            className="absolute flex -translate-x-[calc(100%-3px)] -translate-y-[3px] items-center gap-0.5"
                          >
                            {showOpenHall && (
                              <span
                                title="Truss work active in hall"
                                className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-amber-600/40 bg-amber-100 text-amber-800 shadow-xs"
                              >
                                <AlertTriangle className="h-2.5 w-2.5" />
                              </span>
                            )}
                            {showDanger && (
                              <span
                                title="Active Lift / Danger Zone"
                                className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-red-800/40 bg-red-600 text-white shadow-xs"
                              >
                                <ShieldAlert className="h-2.5 w-2.5" />
                              </span>
                            )}
                            {showBlocker && (
                              <span
                                title="Blocker Reported"
                                className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-red-700/40 bg-red-600 text-white shadow-xs"
                              >
                                <Flag className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </div>
                        )}

                      {showCrewTag && width >= 26 && height >= 20 && (
                        <div
                          style={{
                            left: `${(xmin + xmax) / 20}%`,
                            top: `${ymax / 10}%`,
                            maxWidth: `${Math.max(24, width - 2)}px`,
                          }}
                          className="absolute -translate-x-1/2 -translate-y-[calc(100%-1px)]"
                        >
                          <span className="block truncate rounded-[3px] border border-blue-700/50 bg-blue-600 px-1 py-[1px] text-[8.5px] leading-none font-bold text-white shadow-xs">
                            {visual.claimedBy}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Crisp Screen-Space Resize Handles in Edit Mode */}
            {showOverlay && isEditMode && editTool === "select" && selectedBooth && selectedIndex !== null && (
              <div
                style={{
                  left: `${selectedBooth.box_2d[1] / 10}%`,
                  top: `${selectedBooth.box_2d[0] / 10}%`,
                  width: `${(selectedBooth.box_2d[3] - selectedBooth.box_2d[1]) / 10}%`,
                  height: `${(selectedBooth.box_2d[2] - selectedBooth.box_2d[0]) / 10}%`,
                }}
                className="pointer-events-none absolute z-10 ring-2 ring-blue-600"
              >
                {resizeHandles.map(({ handle, style }) => (
                  <div
                    key={handle}
                    style={{
                      left: style.left,
                      top: style.top,
                      cursor: getHandleCursor(handle),
                      touchAction: "none",
                    }}
                    onPointerDown={(e) => startResize(e, selectedIndex, handle)}
                    className="pointer-events-auto absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-[2px] border border-blue-600 bg-white shadow-xs transition-transform hover:scale-125"
                  />
                ))}
              </div>
            )}

            {/* Floating Booth Editor Toolbar in Edit Mode */}
            {showOverlay && isEditMode && selectedBooth && selectedIndex !== null && floatingEditorPosition && !isDragging && (
              <div
                style={floatingEditorPosition}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute z-20 flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 shadow-lg"
              >
                <div className="flex flex-col gap-0.5">
                  <label
                    htmlFor="floating-booth-number"
                    className="text-[10px] font-medium text-slate-500"
                  >
                    Booth ID
                  </label>
                  <input
                    ref={boothInputRef}
                    id="floating-booth-number"
                    type="text"
                    value={selectedBooth.booth_number}
                    onChange={(e) => onUpdateBoothNumber(selectedIndex, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.currentTarget.blur();
                      } else if (e.key === "Escape") {
                        onSelectBooth(null);
                      }
                    }}
                    className="w-24 rounded border border-slate-300 bg-slate-50 px-2 py-1 font-mono text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="hidden border-l border-slate-200 pl-2 sm:block">
                  <p className="text-[10px] font-medium text-slate-500">Coordinates</p>
                  <p className="font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                    [{selectedBooth.box_2d.join(", ")}]
                  </p>
                </div>

                <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
                  <button
                    type="button"
                    onClick={() => onSelectBooth(null)}
                    title="Done Editing"
                    className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteBooth(selectedIndex)}
                    title="Delete Booth (Delete key)"
                    className="inline-flex h-7 w-7 items-center justify-center rounded border border-red-200 bg-red-50 text-red-600 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {isAnalyzing && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center rounded bg-slate-900/35 backdrop-blur-[2px]">
                <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-5 py-3.5 shadow-lg">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  <div className="text-left">
                    <p className="text-sm font-semibold text-slate-900">
                      {loadingText || "Detecting exhibition booths..."}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      Running high-precision spatial reasoning · {elapsedSeconds}s
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Hover Booth Tooltip */}
        {activeBooth &&
          hoveredIndex !== null &&
          pointerPos &&
          showOverlay &&
          !isDragging &&
          !(isEditMode && hoveredIndex === selectedIndex) && (
            <div
              style={{
                left: `${Math.min(stageSize.width - 230, pointerPos.x + 14)}px`,
                top: `${Math.max(12, pointerPos.y - 68)}px`,
              }}
              className="pointer-events-none absolute z-30 max-w-[220px] rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-white shadow-md"
            >
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-xs font-semibold text-slate-300">Booth</span>
                <span className="font-mono text-sm font-bold text-white">
                  {activeBooth.booth_number}
                </span>
              </div>
              {activeBoothVisual && (
                <p className="mt-1 text-[11px] font-medium text-slate-100">
                  {activeBoothVisual.statusLabel}
                </p>
              )}
              {!isEditMode && activeBoothVisual?.claimedBy && (
                <p className="mt-0.5 text-[10px] font-medium text-blue-300">
                  Assigned / Claimed: {activeBoothVisual.claimedBy}
                </p>
              )}
              {!isEditMode && activeBoothVisual?.completedBy && (
                <p className="mt-0.5 text-[10px] font-medium text-emerald-300">
                  Completed by: {activeBoothVisual.completedBy}
                </p>
              )}
              {!isEditMode && activeBoothVisual?.openHallWarning && (
                <p className="mt-0.5 text-[10px] text-amber-300">
                  Truss work active in hall
                </p>
              )}
              {!isEditMode && getBoothStatus(activeBooth).hasBlocker && (
                <p className="mt-0.5 line-clamp-2 text-[10px] text-red-300">
                  {getBoothStatus(activeBooth).blockerNote || "Blocker reported"}
                </p>
              )}
              <div className="mt-1 font-mono text-[10px] text-slate-400 tabular-nums">
                [{activeBooth.box_2d.join(", ")}]
              </div>
            </div>
          )}

        {/* Floating Zone Truss & Supervisor Crew Assignment Bar */}
        {canZoneSelect && showOverlay && zoneSelectedIndices.length > 0 && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed bottom-5 left-1/2 z-40 flex max-w-[95vw] -translate-x-1/2 flex-col gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 shadow-xl lg:absolute lg:bottom-4"
          >
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="pr-1 text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                {zoneSelectedIndices.length}{" "}
                {zoneSelectedIndices.length === 1 ? "booth" : "booths"} selected
              </span>
              <div className="hidden h-4 w-px bg-slate-200 sm:block" />
              <button
                type="button"
                onClick={() => onBatchSetTrussStatus(zoneSelectedIndices, "completed")}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                Truss Completed
              </button>
              <button
                type="button"
                onClick={() => onBatchSetTrussStatus(zoneSelectedIndices, "danger_zone")}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 whitespace-nowrap"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Active Lift / Danger Zone
              </button>
              <button
                type="button"
                onClick={() => onBatchSetTrussStatus(zoneSelectedIndices, "pending")}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                Pending
              </button>
              <button
                type="button"
                onClick={() => onZoneSelectionChange([])}
                title="Clear selection"
                className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {activeRole === "supervisor" && !isReadOnly && onBatchAssignCrew && (
              <div className="flex flex-wrap items-center justify-center gap-2 border-t border-slate-200 pt-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 whitespace-nowrap">
                  <Users className="h-3.5 w-3.5" />
                  Assign to Crew
                </span>
                <select
                  aria-label="Trade stage to assign"
                  value={assignStage}
                  onChange={(e) => setAssignStage(e.target.value as TrackedStageKey)}
                  className="rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
                >
                  {TRACKED_STAGE_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {TRACKED_STAGE_LABELS[key]}
                    </option>
                  ))}
                </select>
                {(() => {
                  const customDiscovered = effectiveCrewOptions.filter(
                    (c) => !DEFAULT_CREW_PRESETS.includes(c)
                  );
                  const matchesOption = effectiveCrewOptions.some(
                    (c) => c.toLowerCase() === assignCrewDraft.trim().toLowerCase()
                  );
                  const showCustomInput = isAssignCustomMode || !matchesOption;
                  const selectVal = showCustomInput
                    ? "__custom__"
                    : effectiveCrewOptions.find(
                        (c) => c.toLowerCase() === assignCrewDraft.trim().toLowerCase()
                      ) ?? "__custom__";
                  return (
                    <>
                      <select
                        aria-label="Choose crew to assign"
                        value={selectVal}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "__custom__") {
                            setIsAssignCustomMode(true);
                            setAssignCrewDraft("");
                          } else {
                            setIsAssignCustomMode(false);
                            setAssignCrewDraft(val);
                          }
                        }}
                        className="rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
                      >
                        {customDiscovered.length > 0 && (
                          <optgroup label="Active Custom Crews">
                            {customDiscovered.map((crew) => (
                              <option key={crew} value={crew}>
                                {crew}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Crew Presets (1–20)">
                          {DEFAULT_CREW_PRESETS.map((preset) => (
                            <option key={preset} value={preset}>
                              {preset}
                            </option>
                          ))}
                        </optgroup>
                        <option value="__custom__">Custom Crew Name...</option>
                      </select>
                      {showCustomInput && (
                        <input
                          type="text"
                          value={assignCrewDraft}
                          onChange={(e) => setAssignCrewDraft(e.target.value)}
                          placeholder="e.g. Matti & Teppo"
                          aria-label="Custom crew name to assign"
                          autoFocus
                          className="w-32 rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                        />
                      )}
                    </>
                  );
                })()}
                <button
                  type="button"
                  disabled={!assignCrewDraft.trim()}
                  onClick={() =>
                    onBatchAssignCrew(
                      zoneSelectedIndices,
                      assignStage,
                      assignCrewDraft.trim()
                    )
                  }
                  className="inline-flex min-h-[30px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap"
                >
                  Assign {assignCrewDraft.trim() || "Crew"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onBatchAssignCrew(zoneSelectedIndices, assignStage, undefined)
                  }
                  className="inline-flex min-h-[30px] items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                >
                  Clear Crew
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
