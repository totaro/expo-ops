import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Flag,
  Lock,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import type {
  ActiveRole,
  BoothStatus,
  ConstructionStageStatus,
  DetectedBooth,
  HallWorkflowState,
  SequentialTradeKey,
  TrackedStageKey,
  TrussStatus,
  WorkspaceMode,
} from "../types/booth";
import {
  DEFAULT_CREW_PRESETS,
  doesBoothMatchCrew,
  getBoothStatus,
  getBoothVisualState,
  getStageCrew,
  getStageUnlockInfo,
} from "../utils/workflow";

export type InspectorTab = "list" | "issues" | "json";

interface InspectorDrawerProps {
  isOpen: boolean;
  hallName: string;
  booths: DetectedBooth[];
  hasAnalyzed: boolean;
  workspaceMode: WorkspaceMode;
  activeRole: ActiveRole;
  activeCrew?: string;
  onlyMyCrewFilter?: boolean;
  crewFilterTarget?: string;
  availableCrews?: string[];
  isReadOnly?: boolean;
  hallWorkflow: HallWorkflowState;
  durationMs: number | null;
  activeModel: string | null;
  activeReasoningDepth: string | null;
  saveStatusMessage: string | null;
  hoveredIndex: number | null;
  selectedIndex: number | null;
  requestedTab?: InspectorTab | null;
  onRequestedTabHandled?: () => void;
  onClearCrewFilter?: () => void;
  onHallNameChange: (name: string) => void;
  onHoverBooth: (index: number | null) => void;
  onSelectBooth: (index: number | null) => void;
  onFocusBoothIndex: (index: number) => void;
  onDeleteBooth: (index: number) => void;
  onToggleHallMeasurement: (completed: boolean) => void;
  onToggleHallMeasurementClaim?: (crewName: string | undefined) => void;
  onUpdateBoothStatus: (index: number, patch: Partial<BoothStatus>) => void;
  onSetStageCrew?: (
    index: number,
    stage: TrackedStageKey,
    crewName: string | undefined,
    source?: "claim" | "assign" | "release"
  ) => void;
  onExportHallJson: () => void;
  onClose: () => void;
}

const SEQUENTIAL_STAGE_META: Array<{
  key: SequentialTradeKey;
  number: number;
  label: string;
}> = [
  { key: "electrical", number: 3, label: "Electrical Cabling" },
  { key: "carpeting", number: 4, label: "Carpeting" },
  { key: "construction", number: 5, label: "Booth Construction" },
  { key: "lighting", number: 6, label: "Booth Lighting" },
  { key: "furniture", number: 7, label: "Furniture" },
];

function getDotColorClass(category: string): string {
  switch (category) {
    case "completed":
      return "bg-emerald-600";
    case "completed_partial":
      return "bg-emerald-200 border border-dashed border-emerald-700";
    case "ready":
      return "bg-amber-500";
    case "danger":
    case "blocked":
      return "bg-red-600";
    case "in_progress":
      return "bg-blue-600";
    default:
      return "bg-slate-400";
  }
}

function getBadgeTextClass(category: string): string {
  switch (category) {
    case "completed":
    case "completed_partial":
      return "text-emerald-700";
    case "ready":
      return "text-amber-700";
    case "danger":
    case "blocked":
      return "text-red-700";
    case "in_progress":
      return "text-blue-700";
    default:
      return "text-slate-500";
  }
}

export function InspectorDrawer({
  isOpen,
  hallName,
  booths,
  hasAnalyzed,
  workspaceMode,
  activeRole,
  activeCrew = "",
  onlyMyCrewFilter = false,
  crewFilterTarget,
  availableCrews,
  isReadOnly = false,
  hallWorkflow,
  durationMs,
  activeModel,
  activeReasoningDepth,
  saveStatusMessage,
  hoveredIndex,
  selectedIndex,
  requestedTab,
  onRequestedTabHandled,
  onClearCrewFilter,
  onHallNameChange,
  onHoverBooth,
  onSelectBooth,
  onFocusBoothIndex,
  onDeleteBooth,
  onToggleHallMeasurement,
  onToggleHallMeasurementClaim,
  onUpdateBoothStatus,
  onSetStageCrew,
  onExportHallJson,
  onClose,
}: InspectorDrawerProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>("list");
  const [searchQuery, setSearchQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [blockerFormOpen, setBlockerFormOpen] = useState(false);
  const [blockerNoteDraft, setBlockerNoteDraft] = useState("");
  const [supervisorAssignDraft, setSupervisorAssignDraft] = useState<
    Partial<Record<TrackedStageKey, string>>
  >({});

  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab);
      onRequestedTabHandled?.();
    }
  }, [requestedTab, onRequestedTabHandled]);

  const selectedBooth = selectedIndex !== null ? booths[selectedIndex] ?? null : null;
  const selectedStatus = useMemo(
    () => (selectedBooth ? getBoothStatus(selectedBooth) : null),
    [selectedBooth]
  );
  const selectedVisual = useMemo(
    () =>
      selectedBooth
        ? getBoothVisualState(selectedBooth, activeRole, hallWorkflow)
        : null,
    [selectedBooth, activeRole, hallWorkflow]
  );

  useEffect(() => {
    if (selectedBooth) {
      const s = getBoothStatus(selectedBooth);
      setBlockerNoteDraft(s.blockerNote);
      setBlockerFormOpen(s.hasBlocker);
    } else {
      setBlockerNoteDraft("");
      setBlockerFormOpen(false);
    }
  }, [selectedIndex, selectedBooth?.booth_number]);

  const effectiveCrewOptions =
    availableCrews && availableCrews.length > 0
      ? availableCrews
      : DEFAULT_CREW_PRESETS;
  const customDiscoveredCrews = useMemo(
    () => effectiveCrewOptions.filter((c) => !DEFAULT_CREW_PRESETS.includes(c)),
    [effectiveCrewOptions]
  );

  const effectiveCrewFilter = (
    crewFilterTarget !== undefined
      ? crewFilterTarget
      : onlyMyCrewFilter && activeRole !== "supervisor" && activeRole !== "hall_measurement"
        ? activeCrew
        : ""
  ).trim();

  const isCrewFilterActive =
    workspaceMode === "view" &&
    activeRole !== "hall_measurement" &&
    effectiveCrewFilter.length > 0;

  const filteredBooths = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return booths
      .map((booth, index) => ({ booth, index }))
      .filter(({ booth }) => {
        if (q && !booth.booth_number.toLowerCase().includes(q)) return false;
        if (
          isCrewFilterActive &&
          !doesBoothMatchCrew(booth, activeRole, effectiveCrewFilter)
        ) {
          return false;
        }
        return true;
      });
  }, [booths, searchQuery, isCrewFilterActive, activeRole, effectiveCrewFilter]);

  const issueBooths = useMemo(() => {
    return booths
      .map((booth, index) => ({ booth, index, status: getBoothStatus(booth) }))
      .filter(({ status }) => status.truss === "danger_zone" || status.hasBlocker);
  }, [booths]);

  const rawJsonString = useMemo(
    () =>
      JSON.stringify(
        {
          workflow: hallWorkflow,
          booths: booths.map((b) => ({
            booth_number: b.booth_number,
            box_2d: b.box_2d,
            status: getBoothStatus(b),
          })),
        },
        null,
        2
      ),
    [booths, hallWorkflow]
  );

  if (!isOpen) return null;

  const showResults = hasAnalyzed || booths.length > 0;
  const showBoothActionPanel =
    workspaceMode === "view" && selectedIndex !== null && selectedBooth && selectedStatus && selectedVisual;

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(rawJsonString);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <>
      <div
        aria-hidden="true"
        onClick={() => (showBoothActionPanel ? onSelectBooth(null) : onClose())}
        className="fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-[1px] lg:hidden"
      />
      <aside
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[75vh] w-full shrink-0 flex-col overflow-hidden rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl lg:static lg:inset-auto lg:z-auto lg:h-auto lg:max-h-none lg:w-[380px] lg:rounded-none lg:border-t-0 lg:border-l lg:shadow-none"
      >
        {/* Mobile/Tablet Slide-Up Bottom Sheet Handle (< 1024px) */}
        <div className="flex justify-center pt-2 pb-1 lg:hidden" aria-hidden="true">
          <span className="h-1.5 w-10 rounded-full bg-slate-300" />
        </div>

        {/* Drawer Header (hidden when Booth Action Panel is open so actions stay above the fold) */}
        {!showBoothActionPanel && (
          <div className="space-y-3 border-b border-slate-200 px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">Hall Inspector</h2>
                  {showResults && (
                    <span className="font-mono text-xs font-semibold text-blue-600 tabular-nums">
                      {booths.length} {booths.length === 1 ? "booth" : "booths"}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  {durationMs !== null ? (
                    <>
                      {(durationMs / 1000).toFixed(2)}s
                      {activeModel ? ` · ${activeModel}` : ""}
                      {activeReasoningDepth ? ` · ${activeReasoningDepth}` : ""}
                    </>
                  ) : (
                    saveStatusMessage || "Normalized 0–1000 coordinates"
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                title="Collapse Inspector"
                aria-label="Close Inspector"
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 lg:min-h-0 lg:border-transparent lg:bg-transparent lg:p-1 lg:text-slate-400 lg:hover:text-slate-700"
              >
                <span className="lg:hidden">Close</span>
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1">
              <label htmlFor="hall-name-input" className="block text-[11px] font-medium text-slate-600">
                Hall Name
              </label>
              <input
                id="hall-name-input"
                type="text"
                value={hallName}
                readOnly={isReadOnly}
                disabled={isReadOnly}
                onChange={(e) => onHallNameChange(e.target.value)}
                placeholder="e.g. Hall B — Main Pavilion"
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none disabled:cursor-default disabled:opacity-75"
              />
            </div>
          </div>
        )}

      {/* Booth Action Panel (View Mode when a booth is selected) */}
      {showBoothActionPanel ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
            <button
              type="button"
              onClick={() => onSelectBooth(null)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200/70 hover:text-slate-900 whitespace-nowrap lg:min-h-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Booths
            </button>
            <div className="flex items-center gap-2">
              <span className="hidden font-mono text-[11px] text-slate-500 tabular-nums sm:inline">
                [{selectedBooth.box_2d.join(", ")}]
              </span>
              <button
                type="button"
                onClick={() => {
                  onSelectBooth(null);
                  if (typeof window !== "undefined" && window.innerWidth < 1024) {
                    onClose();
                  }
                }}
                title="Close Booth Action Panel"
                aria-label="Close Booth Action Panel"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 lg:min-h-0 lg:border-transparent lg:bg-transparent lg:p-1 lg:text-slate-500 lg:hover:bg-slate-200/70 lg:hover:text-slate-900"
              >
                <span className="lg:hidden">Close</span>
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {/* Booth Title & Current Role Status */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Booth Action Panel</p>
                <h3 className="font-mono text-2xl font-bold tracking-tight text-slate-900">
                  {selectedBooth.booth_number}
                </h3>
              </div>
              <div className="flex items-center gap-1.5 pt-1 text-right">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${getDotColorClass(selectedVisual.category)}`}
                />
                <span className={`text-xs font-semibold ${getBadgeTextClass(selectedVisual.category)}`}>
                  {selectedVisual.statusLabel}
                </span>
              </div>
            </div>

            {/* Danger Zone Banner */}
            {selectedStatus.truss === "danger_zone" && (
              <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <div>
                  <p className="font-semibold">Active Lift / Danger Zone</p>
                  <p className="mt-0.5 leading-snug text-red-800">
                    Hard safety lock active. All floor trades (Stages 3–7) are locked even when
                    Open Hall mode is enabled.
                  </p>
                </div>
              </div>
            )}

            {/* Open Hall Warning Banner */}
            {selectedVisual.openHallWarning && selectedStatus.truss !== "danger_zone" && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <p className="leading-snug">
                  <span className="font-semibold">Truss work active in hall.</span> Unlocked via
                  Supervisor Open Hall override — confirm overhead clearance before working.
                </p>
              </div>
            )}

            {/* Active Blocker Banner */}
            {selectedStatus.hasBlocker && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/70 p-2.5 text-xs text-red-900">
                <Flag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Blocker Reported</p>
                  <p className="mt-0.5 break-words text-red-800">
                    {selectedStatus.blockerNote || "Issue flagged on site (no details entered)."}
                  </p>
                </div>
              </div>
            )}

            {/* Primary Mobile-Friendly Stage Action */}
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                {activeRole === "supervisor"
                  ? isReadOnly
                    ? "Supervisor Demo (Read-Only)"
                    : "Supervisor Controls"
                  : activeRole === "hall_measurement"
                    ? "Stage 1 · Hall Measurement"
                    : activeRole === "overhead_trusses"
                      ? "Stage 2 · Overhead Trusses"
                      : activeRole === "electrical"
                        ? "Stage 3 · Electrical Cabling"
                        : activeRole === "carpeting"
                          ? "Stage 4 · Carpeting"
                          : activeRole === "construction"
                            ? "Stage 5 · Booth Construction"
                            : activeRole === "lighting"
                              ? "Stage 6 · Booth Lighting"
                              : "Stage 7 · Furniture"}
              </p>

              {activeRole === "hall_measurement" && (
                <div className="space-y-2">
                  {!hallWorkflow.hallMeasurementCompleted && onToggleHallMeasurementClaim && (
                    hallWorkflow.hallMeasurementClaimedBy ? (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <Users className="h-3.5 w-3.5 text-blue-600" />
                          In Progress · {hallWorkflow.hallMeasurementClaimedBy}
                        </span>
                        <button
                          type="button"
                          onClick={() => onToggleHallMeasurementClaim(undefined)}
                          className="rounded border border-blue-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                        >
                          Release
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!activeCrew.trim()}
                        onClick={() => onToggleHallMeasurementClaim(activeCrew.trim())}
                        className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                      >
                        <Users className="h-4 w-4" />
                        {activeCrew.trim()
                          ? `Claim / Start Work (${activeCrew.trim()})`
                          : "Select My Crew in toolbar to Claim"}
                      </button>
                    )
                  )}

                  {hallWorkflow.hallMeasurementCompleted && hallWorkflow.hallMeasurementCompletedBy && (
                    <p className="flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                      <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                      Completed by {hallWorkflow.hallMeasurementCompletedBy}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      onToggleHallMeasurement(!hallWorkflow.hallMeasurementCompleted)
                    }
                    className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${
                      hallWorkflow.hallMeasurementCompleted
                        ? "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                        : "bg-emerald-600 text-white hover:bg-emerald-700"
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {hallWorkflow.hallMeasurementCompleted
                      ? "Reopen Hall Measurement"
                      : "Mark Hall Measurement Complete"}
                  </button>
                </div>
              )}

              {activeRole === "overhead_trusses" && (() => {
                const trussCrew = getStageCrew(selectedStatus, "truss");
                const trimmedCrew = activeCrew.trim();
                const trussReady =
                  hallWorkflow.hallMeasurementCompleted &&
                  selectedStatus.truss === "pending" &&
                  !selectedStatus.hasBlocker;
                return (
                  <div className="space-y-2">
                    {trussReady && onSetStageCrew && (
                      trussCrew.claimedBy ? (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            <Users className="h-3.5 w-3.5 text-blue-600" />
                            Claimed by {trussCrew.claimedBy}
                            {trimmedCrew &&
                              trussCrew.claimedBy.toLowerCase() !== trimmedCrew.toLowerCase() && (
                                <span className="text-[10px] font-normal text-blue-700">
                                  (other crew)
                                </span>
                              )}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onSetStageCrew(selectedIndex, "truss", undefined, "release")
                            }
                            className="rounded border border-blue-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                          >
                            Release
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!trimmedCrew}
                          onClick={() =>
                            onSetStageCrew(selectedIndex, "truss", trimmedCrew, "claim")
                          }
                          className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                        >
                          <Users className="h-4 w-4" />
                          {trimmedCrew
                            ? `Claim / Start Work (${trimmedCrew})`
                            : "Enter Crew Name to Claim"}
                        </button>
                      )
                    )}

                    {selectedStatus.truss === "completed" && trussCrew.completedBy && (
                      <p className="flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                        <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                        Completed by {trussCrew.completedBy}
                      </p>
                    )}

                    <div className="grid grid-cols-1 gap-2">
                      {(
                        [
                          {
                            value: "completed" as TrussStatus,
                            label: "Mark Overhead Trusses Complete",
                            cls:
                              selectedStatus.truss === "completed"
                                ? "bg-emerald-600 text-white border-emerald-700"
                                : "bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700",
                          },
                          {
                            value: "danger_zone" as TrussStatus,
                            label: "Active Lift / Danger Zone",
                            cls:
                              selectedStatus.truss === "danger_zone"
                                ? "bg-red-600 text-white border-red-700"
                                : "bg-white text-red-800 border-red-300 hover:bg-red-50",
                          },
                          {
                            value: "pending" as TrussStatus,
                            label: "Pending (Not Yet Lifted)",
                            cls:
                              selectedStatus.truss === "pending"
                                ? "bg-slate-800 text-white border-slate-900"
                                : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50",
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onUpdateBoothStatus(selectedIndex, { truss: opt.value })}
                          className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${opt.cls}`}
                        >
                          {opt.value === "completed" && <Check className="h-4 w-4" />}
                          {opt.value === "danger_zone" && <ShieldAlert className="h-4 w-4" />}
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {activeRole === "construction" && (() => {
                const unlock = getStageUnlockInfo(selectedStatus, "construction", hallWorkflow);
                const locked = !unlock.unlocked;
                const stageCrew = getStageCrew(selectedStatus, "construction");
                const trimmedCrew = activeCrew.trim();
                const isPending = selectedStatus.construction === "pending";
                return (
                  <div className="space-y-2">
                    {!locked && isPending && !selectedStatus.hasBlocker && onSetStageCrew && (
                      stageCrew.claimedBy ? (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            <Users className="h-3.5 w-3.5 text-blue-600" />
                            In Progress · {stageCrew.claimedBy}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onSetStageCrew(
                                selectedIndex,
                                "construction",
                                undefined,
                                "release"
                              )
                            }
                            className="rounded border border-blue-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                          >
                            Release
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!trimmedCrew}
                          onClick={() =>
                            onSetStageCrew(
                              selectedIndex,
                              "construction",
                              trimmedCrew,
                              "claim"
                            )
                          }
                          className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                        >
                          <Users className="h-4 w-4" />
                          {trimmedCrew
                            ? `Claim / Start Work (${trimmedCrew})`
                            : "Enter Crew Name to Claim"}
                        </button>
                      )
                    )}

                    {!isPending && stageCrew.completedBy && (
                      <p className="flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                        <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                        {selectedStatus.construction === "completed"
                          ? `Completed by ${stageCrew.completedBy}`
                          : `Built by ${stageCrew.completedBy} (graphics pending)`}
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={locked}
                      onClick={() =>
                        onUpdateBoothStatus(selectedIndex, { construction: "completed" })
                      }
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {selectedStatus.construction === "completed"
                        ? "Construction Complete"
                        : "Mark Fully Complete"}
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() =>
                        onUpdateBoothStatus(selectedIndex, {
                          construction: "built_missing_graphics",
                        })
                      }
                      className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 ${
                        selectedStatus.construction === "built_missing_graphics"
                          ? "border-dashed border-emerald-600 bg-emerald-50 text-emerald-900"
                          : "border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50"
                      }`}
                    >
                      Mark Built (Graphics Pending)
                    </button>
                    {selectedStatus.construction !== "pending" && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateBoothStatus(selectedIndex, { construction: "pending" })
                        }
                        className="flex min-h-[38px] w-full items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Reset Stage to Pending
                      </button>
                    )}
                    {locked && unlock.reason && (
                      <p className="flex items-start gap-1.5 text-[11px] text-slate-600">
                        <Lock className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                        <span>{unlock.reason}</span>
                      </p>
                    )}
                  </div>
                );
              })()}

              {(activeRole === "electrical" ||
                activeRole === "carpeting" ||
                activeRole === "lighting" ||
                activeRole === "furniture") && (() => {
                const unlock = getStageUnlockInfo(selectedStatus, activeRole, hallWorkflow);
                const isDone = selectedStatus[activeRole] === "completed";
                const locked = !isDone && !unlock.unlocked;
                const stageCrew = getStageCrew(selectedStatus, activeRole);
                const trimmedCrew = activeCrew.trim();
                const stageLabel =
                  activeRole === "electrical"
                    ? "Electrical"
                    : activeRole === "carpeting"
                      ? "Carpeting"
                      : activeRole === "lighting"
                        ? "Lighting"
                        : "Furniture";
                return (
                  <div className="space-y-2">
                    {!locked && !isDone && !selectedStatus.hasBlocker && onSetStageCrew && (
                      stageCrew.claimedBy ? (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            <Users className="h-3.5 w-3.5 text-blue-600" />
                            In Progress · {stageCrew.claimedBy}
                            {trimmedCrew &&
                              stageCrew.claimedBy.toLowerCase() !== trimmedCrew.toLowerCase() && (
                                <span className="text-[10px] font-normal text-blue-700">
                                  (other crew)
                                </span>
                              )}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onSetStageCrew(selectedIndex, activeRole, undefined, "release")
                            }
                            className="rounded border border-blue-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                          >
                            Release
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!trimmedCrew}
                          onClick={() =>
                            onSetStageCrew(selectedIndex, activeRole, trimmedCrew, "claim")
                          }
                          className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                        >
                          <Users className="h-4 w-4" />
                          {trimmedCrew
                            ? `Claim / Start Work (${trimmedCrew})`
                            : "Enter Crew Name to Claim"}
                        </button>
                      )
                    )}

                    {isDone && stageCrew.completedBy && (
                      <p className="flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                        <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                        Completed by {stageCrew.completedBy}
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={locked}
                      onClick={() =>
                        onUpdateBoothStatus(selectedIndex, {
                          [activeRole]: isDone ? "pending" : "completed",
                        })
                      }
                      className={`flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 ${
                        isDone
                          ? "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                          : "bg-emerald-600 text-white hover:bg-emerald-700"
                      }`}
                    >
                      {locked ? (
                        <Lock className="h-4 w-4" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      {isDone ? `Reopen ${stageLabel}` : `Mark ${stageLabel} Complete`}
                    </button>
                    {locked && unlock.reason && (
                      <p className="flex items-start gap-1.5 text-[11px] text-slate-600">
                        <Lock className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                        <span>{unlock.reason}</span>
                      </p>
                    )}
                  </div>
                );
              })()}

              {activeRole === "supervisor" && (
                <p className="text-xs leading-snug text-slate-600">
                  {isReadOnly
                    ? "Read-only preview. Switch to Supervisor (Full Admin) and enter the PIN to override stages or report blockers."
                    : "Use the 7-stage timeline below to override any stage out of sequence."}
                </p>
              )}
            </div>

            {/* 7-Stage Construction Timeline */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-900">
                7-Stage Construction Timeline
              </h4>
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                {/* Stage 1: Hall Measurement */}
                <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-900">
                      1. Hall Layout & Measurement
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {hallWorkflow.hallMeasurementCompleted
                        ? hallWorkflow.hallMeasurementCompletedBy
                          ? `Completed · ${hallWorkflow.hallMeasurementCompletedBy}`
                          : "Completed (Hall-wide)"
                        : hallWorkflow.hallMeasurementClaimedBy
                          ? `In Progress · ${hallWorkflow.hallMeasurementClaimedBy}`
                          : "Pending"}
                    </p>
                  </div>
                  {activeRole === "supervisor" && !isReadOnly ? (
                    <button
                      type="button"
                      onClick={() =>
                        onToggleHallMeasurement(!hallWorkflow.hallMeasurementCompleted)
                      }
                      className={`rounded border px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
                        hallWorkflow.hallMeasurementCompleted
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      {hallWorkflow.hallMeasurementCompleted ? "Done" : "Mark Done"}
                    </button>
                  ) : (
                    <span
                      className={`text-[11px] font-semibold ${
                        hallWorkflow.hallMeasurementCompleted
                          ? "text-emerald-700"
                          : hallWorkflow.hallMeasurementClaimedBy
                            ? "text-blue-700"
                            : "text-amber-700"
                      }`}
                    >
                      {hallWorkflow.hallMeasurementCompleted
                        ? "Done"
                        : hallWorkflow.hallMeasurementClaimedBy
                          ? "In Progress"
                          : "Pending"}
                    </span>
                  )}
                </div>

                {/* Stage 2: Overhead Trusses */}
                {(() => {
                  const trussCrew = getStageCrew(selectedStatus, "truss");
                  const trussDraft = supervisorAssignDraft.truss ?? "Crew 1";
                  return (
                    <div className="px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900">2. Overhead Trusses</p>
                          <p
                            className={`text-[11px] ${
                              selectedStatus.truss === "completed"
                                ? "text-emerald-700"
                                : selectedStatus.truss === "danger_zone"
                                  ? "text-red-700"
                                  : trussCrew.claimedBy
                                    ? "text-blue-700"
                                    : "text-slate-500"
                            }`}
                          >
                            {selectedStatus.truss === "completed"
                              ? trussCrew.completedBy
                                ? `Completed · ${trussCrew.completedBy}`
                                : "Truss Completed"
                              : selectedStatus.truss === "danger_zone"
                                ? "Active Lift / Danger Zone"
                                : trussCrew.claimedBy
                                  ? `Assigned / In Progress · ${trussCrew.claimedBy}`
                                  : "Pending"}
                          </p>
                        </div>
                        {(activeRole !== "supervisor" || isReadOnly) && (
                          <span
                            className={`text-[11px] font-semibold ${
                              selectedStatus.truss === "completed"
                                ? "text-emerald-700"
                                : selectedStatus.truss === "danger_zone"
                                  ? "text-red-700"
                                  : trussCrew.claimedBy
                                    ? "text-blue-700"
                                    : "text-amber-700"
                            }`}
                          >
                            {selectedStatus.truss === "completed"
                              ? "Done"
                              : selectedStatus.truss === "danger_zone"
                                ? "Danger"
                                : trussCrew.claimedBy
                                  ? trussCrew.claimedBy
                                  : "Pending"}
                          </span>
                        )}
                      </div>
                      {activeRole === "supervisor" && !isReadOnly && (
                        <div className="mt-2 space-y-1.5">
                          <div className="flex gap-1.5">
                            {(
                              [
                                { val: "pending" as TrussStatus, label: "Pending" },
                                { val: "danger_zone" as TrussStatus, label: "Danger" },
                                { val: "completed" as TrussStatus, label: "Done" },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.val}
                                type="button"
                                onClick={() =>
                                  onUpdateBoothStatus(selectedIndex, { truss: opt.val })
                                }
                                className={`flex-1 rounded border px-2 py-1 text-[11px] font-semibold ${
                                  selectedStatus.truss === opt.val
                                    ? opt.val === "danger_zone"
                                      ? "border-red-600 bg-red-600 text-white"
                                      : opt.val === "completed"
                                        ? "border-emerald-600 bg-emerald-600 text-white"
                                        : "border-slate-700 bg-slate-800 text-white"
                                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                          {selectedStatus.truss === "pending" && onSetStageCrew && (() => {
                            const matchesOption = effectiveCrewOptions.some(
                              (c) => c.toLowerCase() === trussDraft.trim().toLowerCase()
                            );
                            const selectVal = matchesOption
                              ? effectiveCrewOptions.find(
                                  (c) => c.toLowerCase() === trussDraft.trim().toLowerCase()
                                ) ?? "__custom__"
                              : "__custom__";
                            return (
                              <div className="space-y-1.5">
                                <div className="flex items-center gap-1.5">
                                  <select
                                    aria-label="Choose truss crew"
                                    value={selectVal}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setSupervisorAssignDraft((prev) => ({
                                        ...prev,
                                        truss: val === "__custom__" ? "" : val,
                                      }));
                                    }}
                                    className="min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[11px] text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                                  >
                                    {customDiscoveredCrews.length > 0 && (
                                      <optgroup label="Active Custom Crews">
                                        {customDiscoveredCrews.map((crew) => (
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
                                    <option value="__custom__">Custom Crew...</option>
                                  </select>
                                  <button
                                    type="button"
                                    disabled={!trussDraft.trim()}
                                    onClick={() =>
                                      onSetStageCrew(
                                        selectedIndex,
                                        "truss",
                                        trussDraft.trim(),
                                        "assign"
                                      )
                                    }
                                    className="rounded bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap"
                                  >
                                    Assign
                                  </button>
                                  {trussCrew.claimedBy && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onSetStageCrew(selectedIndex, "truss", undefined, "release")
                                      }
                                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                                    >
                                      Clear
                                    </button>
                                  )}
                                </div>
                                {!matchesOption && (
                                  <input
                                    type="text"
                                    value={trussDraft}
                                    onChange={(e) =>
                                      setSupervisorAssignDraft((prev) => ({
                                        ...prev,
                                        truss: e.target.value,
                                      }))
                                    }
                                    placeholder="Custom crew name (e.g. Matti & Teppo)"
                                    aria-label="Custom truss crew name"
                                    className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                                  />
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Stages 3–7: Sequential Trades */}
                {SEQUENTIAL_STAGE_META.map((stage) => {
                  const unlock = getStageUnlockInfo(selectedStatus, stage.key, hallWorkflow);
                  const val = selectedStatus[stage.key];
                  const stageCrew = getStageCrew(selectedStatus, stage.key);
                  const isDone =
                    val === "completed" || val === "built_missing_graphics";
                  const stageDraft = supervisorAssignDraft[stage.key] ?? "Crew 1";
                  const statusText =
                    stage.key === "construction"
                      ? val === "completed"
                        ? stageCrew.completedBy
                          ? `Completed · ${stageCrew.completedBy}`
                          : "Completed"
                        : val === "built_missing_graphics"
                          ? stageCrew.completedBy
                            ? `No Graphics · ${stageCrew.completedBy}`
                            : "Built – Graphics Pending"
                          : stageCrew.claimedBy
                            ? `In Progress · ${stageCrew.claimedBy}`
                            : unlock.unlocked
                              ? "Ready"
                              : "Locked"
                      : val === "completed"
                        ? stageCrew.completedBy
                          ? `Completed · ${stageCrew.completedBy}`
                          : "Completed"
                        : stageCrew.claimedBy
                          ? `In Progress · ${stageCrew.claimedBy}`
                          : unlock.unlocked
                            ? "Ready"
                            : "Locked";

                  const colorCls = isDone
                    ? "text-emerald-700"
                    : stageCrew.claimedBy
                      ? "text-blue-700 font-medium"
                      : unlock.unlocked
                        ? "text-amber-700"
                        : "text-slate-500";

                  return (
                    <div key={stage.key} className="px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900">
                            {stage.number}. {stage.label}
                          </p>
                          <p className={`text-[11px] ${colorCls}`}>
                            {statusText}
                            {stage.key === "furniture" && !unlock.unlocked && !isDone
                              ? " (unlocks after Carpet)"
                              : ""}
                          </p>
                        </div>

                        {activeRole === "supervisor" && !isReadOnly && stage.key !== "construction" && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateBoothStatus(selectedIndex, {
                                [stage.key]: val === "completed" ? "pending" : "completed",
                              })
                            }
                            className={`rounded border px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
                              val === "completed"
                                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                            }`}
                          >
                            {val === "completed" ? "Done" : "Mark Done"}
                          </button>
                        )}
                      </div>

                      {activeRole === "supervisor" && !isReadOnly && stage.key === "construction" && (
                        <div className="mt-2 flex gap-1.5">
                          {(
                            [
                              { val: "pending" as ConstructionStageStatus, label: "Pending" },
                              {
                                val: "built_missing_graphics" as ConstructionStageStatus,
                                label: "No Graphics",
                              },
                              { val: "completed" as ConstructionStageStatus, label: "Done" },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.val}
                              type="button"
                              onClick={() =>
                                onUpdateBoothStatus(selectedIndex, { construction: opt.val })
                              }
                              className={`flex-1 rounded border px-1.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                                selectedStatus.construction === opt.val
                                  ? opt.val === "pending"
                                    ? "border-slate-700 bg-slate-800 text-white"
                                    : "border-emerald-600 bg-emerald-600 text-white"
                                  : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}

                      {activeRole === "supervisor" && !isReadOnly && !isDone && onSetStageCrew && (() => {
                        const matchesOption = effectiveCrewOptions.some(
                          (c) => c.toLowerCase() === stageDraft.trim().toLowerCase()
                        );
                        const selectVal = matchesOption
                          ? effectiveCrewOptions.find(
                              (c) => c.toLowerCase() === stageDraft.trim().toLowerCase()
                            ) ?? "__custom__"
                          : "__custom__";
                        return (
                          <div className="mt-2 space-y-1.5">
                            <div className="flex items-center gap-1.5">
                              <select
                                aria-label={`Choose ${stage.label} crew`}
                                value={selectVal}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setSupervisorAssignDraft((prev) => ({
                                    ...prev,
                                    [stage.key]: val === "__custom__" ? "" : val,
                                  }));
                                }}
                                className="min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-1 text-[11px] text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                              >
                                {customDiscoveredCrews.length > 0 && (
                                  <optgroup label="Active Custom Crews">
                                    {customDiscoveredCrews.map((crew) => (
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
                                <option value="__custom__">Custom Crew...</option>
                              </select>
                              <button
                                type="button"
                                disabled={!stageDraft.trim()}
                                onClick={() =>
                                  onSetStageCrew(
                                    selectedIndex,
                                    stage.key,
                                    stageDraft.trim(),
                                    "assign"
                                  )
                                }
                                className="rounded bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap"
                              >
                                Assign
                              </button>
                              {stageCrew.claimedBy && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSetStageCrew(selectedIndex, stage.key, undefined, "release")
                                  }
                                  className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                            {!matchesOption && (
                              <input
                                type="text"
                                value={stageDraft}
                                onChange={(e) =>
                                  setSupervisorAssignDraft((prev) => ({
                                    ...prev,
                                    [stage.key]: e.target.value,
                                  }))
                                }
                                placeholder="Custom crew name (e.g. Matti & Teppo)"
                                aria-label={`Custom ${stage.label} crew name`}
                                className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                              />
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Report Blocker Form */}
            <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Flag className="h-3.5 w-3.5 text-red-600" />
                  Blocker / Site Issue
                </span>
                {!isReadOnly && !blockerFormOpen && (
                  <button
                    type="button"
                    onClick={() => setBlockerFormOpen(true)}
                    className="rounded border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                  >
                    Report Blocker
                  </button>
                )}
              </div>

              {isReadOnly ? (
                <p className="text-xs text-slate-500">
                  {selectedStatus.hasBlocker
                    ? selectedStatus.blockerNote || "Blocker reported on site."
                    : "No blockers reported for this booth."}
                </p>
              ) : (
                blockerFormOpen && (
                  <div className="space-y-2 pt-1">
                    <textarea
                      rows={3}
                      value={blockerNoteDraft}
                      onChange={(e) => setBlockerNoteDraft(e.target.value)}
                      placeholder="Describe the issue (e.g. missing power drop, crate blocking aisle, damaged panel)..."
                      className="w-full resize-none rounded-md border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:bg-white focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateBoothStatus(selectedIndex, {
                            hasBlocker: true,
                            blockerNote: blockerNoteDraft.trim(),
                          });
                        }}
                        className="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        <Flag className="h-3.5 w-3.5" />
                        {selectedStatus.hasBlocker ? "Update Blocker" : "Save Blocker"}
                      </button>
                      {selectedStatus.hasBlocker ? (
                        <button
                          type="button"
                          onClick={() => {
                            setBlockerNoteDraft("");
                            setBlockerFormOpen(false);
                            onUpdateBoothStatus(selectedIndex, {
                              hasBlocker: false,
                              blockerNote: "",
                            });
                          }}
                          className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Clear
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setBlockerNoteDraft("");
                            setBlockerFormOpen(false);
                          }}
                          className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Tab Switcher */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2">
            <div className="flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab("list")}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === "list"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Booth List
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("issues")}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === "issues"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Issues{issueBooths.length > 0 ? ` (${issueBooths.length})` : ""}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("json")}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeTab === "json"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Raw JSON
              </button>
            </div>

            {activeTab === "json" && booths.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onExportHallJson}
                  title="Export Hall JSON"
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="h-3 w-3" />
                  Export
                </button>
              </div>
            )}
          </div>

          {/* Drawer Content */}
          {!showResults ? (
            <div className="flex flex-1 items-center justify-center p-6 text-center">
              <div className="max-w-[240px]">
                <p className="text-sm font-medium text-slate-700">No booths yet</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Analyze a floor plan with Gemini, switch to Edit Floor Plan to draw booths manually,
                  or import a saved Hall JSON file.
                </p>
              </div>
            </div>
          ) : activeTab === "list" ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="space-y-2 border-b border-slate-100 p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter booth number..."
                    className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
                {isCrewFilterActive && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] text-blue-900">
                    <span className="truncate font-semibold">
                      {activeRole === "supervisor"
                        ? `Crew Filter: ${effectiveCrewFilter}`
                        : `My Crew Filter: ${effectiveCrewFilter}`}
                    </span>
                    {onClearCrewFilter && (
                      <button
                        type="button"
                        onClick={onClearCrewFilter}
                        className="font-semibold text-blue-700 underline hover:text-blue-900 whitespace-nowrap"
                      >
                        Show all
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto">
                {filteredBooths.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {booths.length === 0
                      ? "No booths in this layout yet."
                      : isCrewFilterActive
                        ? activeRole === "supervisor"
                          ? `No booths currently assigned to or claimed by "${effectiveCrewFilter}" in this hall.`
                          : `No booths currently assigned to or claimed by "${effectiveCrewFilter}" in this trade.`
                        : `No booths matching "${searchQuery}".`}
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-[11px] font-medium text-slate-500">
                      <tr className="border-b border-slate-200">
                        <th className="px-4 py-2">Booth</th>
                        <th className="px-3 py-2 text-right">
                          {workspaceMode === "edit" ? "box_2d [y0, x0, y1, x1]" : "Status"}
                        </th>
                        {workspaceMode === "edit" && (
                          <th className="w-8 px-2 py-2" aria-label="Delete" />
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredBooths.map(({ booth, index }) => {
                        const isHighlighted =
                          hoveredIndex === index || selectedIndex === index;
                        const visual = getBoothVisualState(booth, activeRole, hallWorkflow);
                        return (
                          <tr
                            key={`row-${index}`}
                            onMouseEnter={() => onHoverBooth(index)}
                            onMouseLeave={() => onHoverBooth(null)}
                            onClick={() =>
                              onSelectBooth(selectedIndex === index ? null : index)
                            }
                            className={`group cursor-pointer transition-colors ${
                              isHighlighted ? "bg-blue-50" : "hover:bg-slate-50"
                            }`}
                          >
                            <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                              <span className="inline-flex items-center gap-2">
                                <span
                                  className={`h-2 w-2 shrink-0 rounded-full ${getDotColorClass(
                                    visual.category
                                  )}`}
                                />
                                {booth.booth_number}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right text-[11px]">
                              {workspaceMode === "edit" ? (
                                <span className="font-mono text-slate-600 tabular-nums">
                                  [{booth.box_2d.join(", ")}]
                                </span>
                              ) : (
                                <span className={`font-medium ${getBadgeTextClass(visual.category)}`}>
                                  {visual.statusLabel}
                                </span>
                              )}
                            </td>
                            {workspaceMode === "edit" && (
                              <td className="px-2 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteBooth(index);
                                  }}
                                  title={`Delete ${booth.booth_number}`}
                                  className="rounded p-1 text-slate-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 focus:opacity-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : activeTab === "issues" ? (
            <div className="flex-1 overflow-y-auto p-3">
              {issueBooths.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                  <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-600" />
                  <p className="text-xs font-semibold text-slate-800">No active issues</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Active lift danger zones and reported booth blockers will appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {issueBooths.map(({ booth, index, status }) => (
                    <button
                      key={`issue-${index}`}
                      type="button"
                      onClick={() => onFocusBoothIndex(index)}
                      onMouseEnter={() => onHoverBooth(index)}
                      onMouseLeave={() => onHoverBooth(null)}
                      className="w-full rounded-lg border border-red-200 bg-red-50/60 p-3 text-left transition-colors hover:bg-red-50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-bold text-slate-900">
                          {booth.booth_number}
                        </span>
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-red-700">
                          {status.truss === "danger_zone" && (
                            <span className="inline-flex items-center gap-1">
                              <ShieldAlert className="h-3.5 w-3.5" />
                              Danger Zone
                            </span>
                          )}
                          {status.hasBlocker && (
                            <span className="inline-flex items-center gap-1">
                              <Flag className="h-3.5 w-3.5" />
                              Blocker
                            </span>
                          )}
                        </div>
                      </div>
                      {status.hasBlocker && (
                        <p className="mt-1 text-xs leading-snug text-red-900">
                          {status.blockerNote || "Blocker reported (no note entered)."}
                        </p>
                      )}
                      {status.truss === "danger_zone" && !status.hasBlocker && (
                        <p className="mt-1 text-xs leading-snug text-red-900">
                          Active overhead lift — floor trades locked.
                        </p>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto bg-slate-950 p-4">
              <pre className="font-mono text-xs leading-relaxed text-slate-100 tabular-nums">
                {rawJsonString}
              </pre>
            </div>
          )}
        </>
      )}
    </aside>
    </>
  );
}
