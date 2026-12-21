import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Building2,
  Check,
  ChevronDown,
  Copy,
  LayoutGrid,
  PencilLine,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { HallRecord } from "../types/booth";
import { computeHallProgress } from "../utils/workflow";

interface HallSwitcherMenuProps {
  halls: HallRecord[];
  activeHallId: string;
  isSupervisor: boolean;
  canOpenOverview?: boolean;
  onSelectHall: (hallId: string) => void;
  onCreateHall: () => void;
  onDuplicateHall: (hallId: string) => void;
  onReplaceFloorPlan: () => void;
  onRenameHall: (hallId: string, newName: string) => void;
  onDeleteHall: (hallId: string) => void;
  onOpenOverview: () => void;
}

export function HallSwitcherMenu({
  halls,
  activeHallId,
  isSupervisor,
  canOpenOverview = isSupervisor,
  onSelectHall,
  onCreateHall,
  onDuplicateHall,
  onReplaceFloorPlan,
  onRenameHall,
  onDeleteHall,
  onOpenOverview,
}: HallSwitcherMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({
    top: 56,
    left: 16,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const activeHall = halls.find((h) => h.id === activeHallId) ?? halls[0];

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = 288; // w-72
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - menuWidth - margin);
    const left = Math.min(Math.max(margin, rect.left), maxLeft);
    const top = Math.min(rect.bottom + 6, Math.max(margin, window.innerHeight - 120));
    setMenuPos({ top, left });
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setRenaming(false);
      setConfirmDelete(false);
      return;
    }

    updateMenuPosition();

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    const handleReposition = () => {
      updateMenuPosition();
    };

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleEsc);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleEsc);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [isOpen, updateMenuPosition]);

  useEffect(() => {
    if (renaming && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renaming]);

  const submitRename = () => {
    const trimmed = renameDraft.trim();
    if (trimmed && activeHall) {
      onRenameHall(activeHall.id, trimmed);
    }
    setRenaming(false);
  };

  if (!activeHall) return null;

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          if (!isOpen) updateMenuPosition();
          setIsOpen((prev) => !prev);
        }}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className="inline-flex min-h-[36px] max-w-[144px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-900 transition-colors hover:border-slate-300 hover:bg-white whitespace-nowrap shrink-0 md:min-h-[34px] md:max-w-[200px] md:gap-2 lg:max-w-[230px]"
      >
        <Building2 className="h-3.5 w-3.5 shrink-0 text-blue-600" />
        <span className="truncate">{activeHall.name}</span>
        <span className="font-mono text-[11px] font-medium text-slate-500 tabular-nums">
          {activeHall.booths.length}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ top: menuPos.top, left: menuPos.left }}
            className="fixed z-[9999] max-h-[calc(100vh-72px)] w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            {/* Halls List */}
            <div className="max-h-60 overflow-y-auto p-1.5">
            <p className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Exhibition Halls ({halls.length})
            </p>
            {halls.map((hall) => {
              const isCurrent = hall.id === activeHall.id;
              const progress = computeHallProgress(hall.booths, hall.workflow);
              return (
                <button
                  key={hall.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onSelectHall(hall.id);
                    setIsOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                    isCurrent
                      ? "bg-blue-50 font-semibold text-blue-900"
                      : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="w-3.5 shrink-0">
                      {isCurrent && <Check className="h-3.5 w-3.5 text-blue-600" />}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate">{hall.name}</p>
                      <p className="text-[10px] font-normal text-slate-500 tabular-nums">
                        {hall.booths.length} {hall.booths.length === 1 ? "booth" : "booths"}
                        {hall.floorPlan ? "" : " · No floor plan"}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                    {progress.overallPct}%
                  </span>
                </button>
              );
            })}
          </div>

          {canOpenOverview && !isSupervisor && (
            <div className="border-t border-slate-100 p-1.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsOpen(false);
                  onOpenOverview();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-blue-600" />
                All Halls Overview
              </button>
            </div>
          )}

          {isSupervisor && (
            <>
              <div className="border-t border-slate-100 p-1.5">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOpen(false);
                    onOpenOverview();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <LayoutGrid className="h-3.5 w-3.5 text-blue-600" />
                  All Halls Overview
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOpen(false);
                    onCreateHall();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5 text-emerald-600" />
                  New Empty Hall
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOpen(false);
                    onDuplicateHall(activeHall.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5 text-slate-500" />
                  Duplicate Current Hall
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOpen(false);
                    onReplaceFloorPlan();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-slate-500" />
                  Replace Floor Plan / Re-scan
                </button>
              </div>

              <div className="border-t border-slate-100 p-1.5">
                {renaming ? (
                  <div className="space-y-1.5 px-2 py-1.5">
                    <input
                      ref={renameInputRef}
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") submitRename();
                        if (e.key === "Escape") setRenaming(false);
                      }}
                      placeholder="Hall name..."
                      className="w-full rounded-md border border-blue-400 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:outline-none"
                    />
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={submitRename}
                        className="flex-1 rounded-md bg-blue-600 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenaming(false)}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setConfirmDelete(false);
                      setRenameDraft(activeHall.name);
                      setRenaming(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <PencilLine className="h-3.5 w-3.5 text-slate-500" />
                    Rename "{activeHall.name}"
                  </button>
                )}

                {confirmDelete ? (
                  <div className="mt-1 space-y-1.5 rounded-lg border border-red-200 bg-red-50 p-2">
                    <p className="text-[11px] font-medium text-red-900">
                      Delete "{activeHall.name}" and its booths?
                    </p>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteHall(activeHall.id);
                          setConfirmDelete(false);
                          setIsOpen(false);
                        }}
                        className="flex-1 rounded-md bg-red-600 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                      >
                        Delete Hall
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-md border border-red-200 bg-white px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-100"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={halls.length <= 1}
                    onClick={() => {
                      setRenaming(false);
                      setConfirmDelete(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Hall
                  </button>
                )}
              </div>
            </>
          )}
        </div>,
          document.body
        )}
    </div>
  );
}
