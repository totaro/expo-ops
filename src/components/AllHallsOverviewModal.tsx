import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Copy,
  Flag,
  Lock,
  PencilLine,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import type { HallRecord } from "../types/booth";
import { summarizeHallsProgress } from "../utils/workflow";

interface AllHallsOverviewModalProps {
  isOpen: boolean;
  isReadOnly?: boolean;
  eventName: string;
  eventSubtitle: string;
  halls: HallRecord[];
  activeHallId: string;
  onClose: () => void;
  onOpenHall: (hallId: string) => void;
  onCreateHall: () => void;
  onDuplicateHall: (hallId: string) => void;
  onRenameHall: (hallId: string, newName: string) => void;
  onDeleteHall: (hallId: string) => void;
  onUpdateEventMetadata?: (next: {
    eventName: string;
    eventSubtitle: string;
  }) => void;
}

export function AllHallsOverviewModal({
  isOpen,
  isReadOnly = false,
  eventName,
  eventSubtitle,
  halls,
  activeHallId,
  onClose,
  onOpenHall,
  onCreateHall,
  onDuplicateHall,
  onRenameHall,
  onDeleteHall,
  onUpdateEventMetadata,
}: AllHallsOverviewModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] = useState(false);
  const [eventNameDraft, setEventNameDraft] = useState(eventName);
  const [eventSubtitleDraft, setEventSubtitleDraft] = useState(eventSubtitle);

  const summary = useMemo(() => summarizeHallsProgress(halls), [halls]);

  if (!isOpen) return null;

  const commitRename = (hallId: string) => {
    const trimmed = editingName.trim();
    if (trimmed) onRenameHall(hallId, trimmed);
    setEditingId(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="All Halls Overview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 backdrop-blur-[2px] sm:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            {!isReadOnly && editingEvent && onUpdateEventMetadata ? (
              <div className="max-w-lg space-y-2">
                <input
                  type="text"
                  autoFocus
                  value={eventNameDraft}
                  onChange={(e) => setEventNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      onUpdateEventMetadata({
                        eventName: eventNameDraft.trim() || eventName,
                        eventSubtitle: eventSubtitleDraft.trim(),
                      });
                      setEditingEvent(false);
                    }
                    if (e.key === "Escape") setEditingEvent(false);
                  }}
                  placeholder="Exhibition / Event Name"
                  className="w-full rounded-lg border border-blue-400 px-2.5 py-1.5 text-sm font-bold text-slate-900 focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={eventSubtitleDraft}
                    onChange={(e) => setEventSubtitleDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        onUpdateEventMetadata({
                          eventName: eventNameDraft.trim() || eventName,
                          eventSubtitle: eventSubtitleDraft.trim(),
                        });
                        setEditingEvent(false);
                      }
                      if (e.key === "Escape") setEditingEvent(false);
                    }}
                    placeholder="Build dates / venue subtitle (optional)"
                    className="min-w-[200px] flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700 focus:border-blue-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateEventMetadata({
                        eventName: eventNameDraft.trim() || eventName,
                        eventSubtitle: eventSubtitleDraft.trim(),
                      });
                      setEditingEvent(false);
                    }}
                    className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingEvent(false)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Building2 className="h-5 w-5 shrink-0 text-blue-600" />
                  <h2 className="truncate text-base font-bold text-slate-900">
                    {eventName}
                  </h2>
                  {isReadOnly && (
                    <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 whitespace-nowrap">
                      Demo Mode (Read-Only)
                    </span>
                  )}
                  {!isReadOnly && onUpdateEventMetadata && (
                    <button
                      type="button"
                      onClick={() => {
                        setEventNameDraft(eventName);
                        setEventSubtitleDraft(eventSubtitle);
                        setEditingEvent(true);
                      }}
                      title="Edit event name"
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <PencilLine className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {eventSubtitle ? `${eventSubtitle} · ` : ""}
                  All Halls Overview — cross-hall construction progress, safety locks, and blockers.
                </p>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close overview"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Project Summary Strip */}
        <div className="grid grid-cols-2 gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5 sm:grid-cols-5 sm:px-6">
          <div>
            <p className="text-[11px] font-medium text-slate-500">Halls</p>
            <p className="font-mono text-lg font-bold text-slate-900 tabular-nums">
              {summary.totalHalls}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-500">Total Booths</p>
            <p className="font-mono text-lg font-bold text-slate-900 tabular-nums">
              {summary.totalBooths}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-500">Overall Progress</p>
            <p className="font-mono text-lg font-bold text-blue-700 tabular-nums">
              {summary.overallPct}%
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-500">Danger Zones</p>
            <p
              className={`font-mono text-lg font-bold tabular-nums ${
                summary.totalDangerZones > 0 ? "text-red-700" : "text-slate-700"
              }`}
            >
              {summary.totalDangerZones}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-slate-500">Active Blockers</p>
            <p
              className={`font-mono text-lg font-bold tabular-nums ${
                summary.totalBlockers > 0 ? "text-red-700" : "text-slate-700"
              }`}
            >
              {summary.totalBlockers}
            </p>
          </div>
        </div>

        {/* Cards Grid */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {summary.perHall.map(({ hall, progress }) => {
              const isCurrent = hall.id === activeHallId;
              const isEditing = editingId === hall.id;
              const isConfirmingDelete = confirmDeleteId === hall.id;

              return (
                <div
                  key={hall.id}
                  className={`flex flex-col rounded-xl border bg-white p-4 transition-shadow hover:shadow-md ${
                    isCurrent ? "border-blue-400 ring-1 ring-blue-100" : "border-slate-200"
                  }`}
                >
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            autoFocus
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") commitRename(hall.id);
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            className="w-full rounded border border-blue-400 px-2 py-1 text-xs font-semibold text-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => commitRename(hall.id)}
                            className="rounded bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <h3 className="truncate text-sm font-bold text-slate-900">
                          {hall.name}
                        </h3>
                      )}
                      <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        {progress.totalBooths}{" "}
                        {progress.totalBooths === 1 ? "booth" : "booths"}
                        {hall.floorPlan ? "" : " · No floor plan yet"}
                      </p>
                    </div>
                    <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                      {progress.overallPct}%
                    </span>
                  </div>

                  {/* Overall Progress Bar */}
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      style={{ width: `${progress.overallPct}%` }}
                      className={`h-full rounded-full transition-all ${
                        progress.overallPct === 100
                          ? "bg-emerald-600"
                          : progress.overallPct > 0
                            ? "bg-blue-600"
                            : "bg-slate-300"
                      }`}
                    />
                  </div>

                  {/* Tier Status Row */}
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium">
                    <span
                      className={`inline-flex items-center gap-1 ${
                        hall.workflow.hallMeasurementCompleted
                          ? "text-emerald-700"
                          : "text-amber-700"
                      }`}
                    >
                      {hall.workflow.hallMeasurementCompleted ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <Lock className="h-3.5 w-3.5" />
                      )}
                      {hall.workflow.hallMeasurementCompleted ? "Measured" : "Measure Pending"}
                    </span>
                    <span
                      className={
                        hall.workflow.trussAccessMode === "open_hall"
                          ? "text-amber-700"
                          : "text-slate-600"
                      }
                    >
                      {hall.workflow.trussAccessMode === "open_hall"
                        ? "Open Hall Truss"
                        : "Strict Truss Lock"}
                    </span>
                  </div>

                  {/* 7-Stage Breakdown */}
                  <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                    {progress.stages.map((stage) => (
                      <div key={stage.key} className="flex items-center gap-2 text-[11px]">
                        <span className="w-[74px] shrink-0 truncate font-medium text-slate-600">
                          {stage.label}
                        </span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <div
                            style={{ width: `${stage.pct}%` }}
                            className={`h-full rounded-full ${
                              stage.pct === 100
                                ? "bg-emerald-600"
                                : stage.pct > 0
                                  ? "bg-blue-500"
                                  : "bg-slate-200"
                            }`}
                          />
                        </div>
                        <span className="w-8 shrink-0 text-right font-mono font-semibold text-slate-700 tabular-nums">
                          {stage.pct}%
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Issues Summary */}
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2.5 text-[11px] font-semibold tabular-nums">
                    <span
                      className={`inline-flex items-center gap-1 ${
                        progress.dangerZoneCount > 0 ? "text-red-700" : "text-slate-500"
                      }`}
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {progress.dangerZoneCount} Danger
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 ${
                        progress.blockerCount > 0 ? "text-red-700" : "text-slate-500"
                      }`}
                    >
                      <Flag className="h-3.5 w-3.5" />
                      {progress.blockerCount} Blockers
                    </span>
                    {progress.graphicsPendingCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {progress.graphicsPendingCount} No Graphics
                      </span>
                    )}
                  </div>

                  {/* Card Actions */}
                  {isConfirmingDelete ? (
                    <div className="mt-3 flex items-center gap-2 border-t border-red-100 pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteHall(hall.id);
                          setConfirmDeleteId(null);
                        }}
                        className="flex-1 rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenHall(hall.id);
                          onClose();
                        }}
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                          isCurrent
                            ? "border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100"
                            : "bg-slate-900 text-white hover:bg-slate-800"
                        }`}
                      >
                        {isCurrent ? "Current Hall" : "Open Hall"}
                        {!isCurrent && <ArrowRight className="h-3.5 w-3.5" />}
                      </button>
                      {!isReadOnly && (
                        <>
                          <button
                            type="button"
                            title="Duplicate hall"
                            onClick={() => onDuplicateHall(hall.id)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Rename hall"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              setEditingId(hall.id);
                              setEditingName(hall.name);
                            }}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                          >
                            <PencilLine className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Delete hall"
                            disabled={halls.length <= 1}
                            onClick={() => {
                              setEditingId(null);
                              setConfirmDeleteId(hall.id);
                            }}
                            className="rounded-lg border border-slate-200 p-1.5 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 sm:px-6">
          {!isReadOnly ? (
            <button
              type="button"
              onClick={() => {
                onCreateHall();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              New Empty Hall
            </button>
          ) : (
            <span className="text-xs font-medium text-slate-500">
              Read-only overview — unlock Supervisor (Full Admin) to manage halls.
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
