import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CalendarDays,
  CalendarRange,
  Check,
  ChevronDown,
  MapPin,
  PencilLine,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { ExhibitionEventSummary } from "../types/booth";
import { formatEventSubtitle, parseEventSubtitle } from "../utils/persistence";

interface EventSwitcherMenuProps {
  events: ExhibitionEventSummary[];
  activeEventId: string;
  isAdminSupervisor: boolean;
  onSelectEvent: (eventId: string) => void;
  onCreateEvent: (input: {
    eventName: string;
    eventSubtitle: string;
    firstHallName: string;
  }) => void;
  onUpdateEvent: (
    eventId: string,
    next: { eventName: string; eventSubtitle: string }
  ) => void;
  onDeleteEvent: (eventId: string) => void;
}

interface EventFormModalState {
  mode: "create" | "edit";
  eventId?: string;
}

export function EventSwitcherMenu({
  events,
  activeEventId,
  isAdminSupervisor,
  onSelectEvent,
  onCreateEvent,
  onUpdateEvent,
  onDeleteEvent,
}: EventSwitcherMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [modalState, setModalState] = useState<EventFormModalState | null>(null);
  const [confirmDeleteEvent, setConfirmDeleteEvent] =
    useState<ExhibitionEventSummary | null>(null);

  const [nameDraft, setNameDraft] = useState("");
  const [venueDraft, setVenueDraft] = useState("");
  const [datesDraft, setDatesDraft] = useState("");
  const [firstHallDraft, setFirstHallDraft] = useState("Hall A");
  const [formError, setFormError] = useState<string | null>(null);

  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({
    top: 56,
    left: 16,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const activeEvent =
    events.find((ev) => ev.id === activeEventId) ?? events[0];

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = Math.min(340, window.innerWidth - 16);
    const margin = 8;
    const maxLeft = Math.max(margin, window.innerWidth - menuWidth - margin);
    const left = Math.min(Math.max(margin, rect.left), maxLeft);
    const top = Math.min(rect.bottom + 6, Math.max(margin, window.innerHeight - 140));
    setMenuPos({ top, left });
  }, []);

  useEffect(() => {
    if (!isOpen) return;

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
    const handleReposition = () => updateMenuPosition();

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
    if (!modalState) return;
    const timer = window.setTimeout(() => {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }, 0);
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalState(null);
    };
    window.addEventListener("keydown", handleEsc);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [modalState]);

  useEffect(() => {
    if (!confirmDeleteEvent) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmDeleteEvent(null);
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [confirmDeleteEvent]);

  const openCreateModal = () => {
    setIsOpen(false);
    setFormError(null);
    setNameDraft("");
    setVenueDraft("");
    setDatesDraft("");
    setFirstHallDraft("Hall A");
    setModalState({ mode: "create" });
  };

  const openEditModal = (ev: ExhibitionEventSummary) => {
    setIsOpen(false);
    setFormError(null);
    const parsed = parseEventSubtitle(ev.subtitle);
    setNameDraft(ev.name);
    setDatesDraft(parsed.dates);
    setVenueDraft(parsed.venue);
    setModalState({ mode: "edit", eventId: ev.id });
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nameDraft.trim();
    if (!cleanName) {
      setFormError("Please enter an Exhibition / Event name.");
      return;
    }

    const subtitle = formatEventSubtitle(datesDraft, venueDraft);
    if (modalState?.mode === "create") {
      onCreateEvent({
        eventName: cleanName,
        eventSubtitle: subtitle,
        firstHallName: firstHallDraft.trim() || "Hall A",
      });
    } else if (modalState?.mode === "edit" && modalState.eventId) {
      onUpdateEvent(modalState.eventId, {
        eventName: cleanName,
        eventSubtitle: subtitle,
      });
    }
    setModalState(null);
  };

  if (!activeEvent) return null;

  return (
    <div className="relative min-w-0 flex-1 md:flex-none">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          if (!isOpen) updateMenuPosition();
          setIsOpen((prev) => !prev);
        }}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        title={`${activeEvent.name}${activeEvent.subtitle ? ` — ${activeEvent.subtitle}` : ""}`}
        className="group flex min-h-[36px] w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-left transition-colors hover:border-slate-300 hover:bg-white md:min-h-[34px] md:w-auto md:max-w-[260px] md:gap-2 lg:max-w-[290px]"
      >
        <CalendarRange className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[11px] font-bold tracking-tight text-slate-900 sm:text-xs">
            {activeEvent.name}
          </p>
          {activeEvent.subtitle && (
            <p className="hidden truncate text-[10px] font-medium text-slate-500 sm:block">
              {activeEvent.subtitle}
            </p>
          )}
        </div>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {/* Portal Dropdown Menu */}
      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ top: menuPos.top, left: menuPos.left }}
            className="fixed z-[9999] max-h-[calc(100vh-72px)] w-[min(340px,calc(100vw-16px))] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="max-h-64 overflow-y-auto p-1.5">
              <p className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Exhibition Events ({events.length})
              </p>
              {events.map((ev) => {
                const isCurrent = ev.id === activeEvent.id;
                return (
                  <button
                    key={ev.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectEvent(ev.id);
                      setIsOpen(false);
                    }}
                    className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      isCurrent
                        ? "bg-indigo-50 font-semibold text-indigo-950"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <span className="mt-0.5 w-3.5 shrink-0">
                        {isCurrent && (
                          <Check className="h-3.5 w-3.5 text-indigo-600" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{ev.name}</p>
                        {ev.subtitle && (
                          <p className="truncate text-[10px] font-normal text-slate-500">
                            {ev.subtitle}
                          </p>
                        )}
                        <p className="mt-0.5 text-[10px] font-normal text-slate-500 tabular-nums">
                          {ev.hallCount} {ev.hallCount === 1 ? "hall" : "halls"} ·{" "}
                          {ev.totalBooths}{" "}
                          {ev.totalBooths === 1 ? "booth" : "booths"}
                          {ev.blockerCount > 0 ? ` · ${ev.blockerCount} blockers` : ""}
                        </p>
                      </div>
                    </div>
                    <span className="mt-0.5 shrink-0 font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                      {ev.overallPct}%
                    </span>
                  </button>
                );
              })}
            </div>

            {isAdminSupervisor && (
              <>
                <div className="border-t border-slate-100 p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={openCreateModal}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Exhibition Event
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openEditModal(activeEvent)}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <PencilLine className="h-3.5 w-3.5 text-slate-500" />
                    Edit Event Details
                  </button>
                </div>

                <div className="border-t border-slate-100 p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    disabled={events.length <= 1}
                    onClick={() => {
                      setIsOpen(false);
                      setConfirmDeleteEvent(activeEvent);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Event
                  </button>
                </div>
              </>
            )}
          </div>,
          document.body
        )}

      {/* Create / Edit Event Modal */}
      {modalState &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              modalState.mode === "create"
                ? "Create New Exhibition Event"
                : "Edit Exhibition Event Details"
            }
            onClick={() => setModalState(null)}
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          >
            <form
              onSubmit={handleSubmitForm}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            >
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    <CalendarRange className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {modalState.mode === "create"
                        ? "New Exhibition Event"
                        : "Edit Exhibition Event"}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {modalState.mode === "create"
                        ? "Creates a new event with its first empty hall."
                        : "Updates event metadata across all halls in this event."}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setModalState(null)}
                  aria-label="Close modal"
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="expo-event-name"
                    className="mb-1 block text-[11px] font-semibold text-slate-700"
                  >
                    Event Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    ref={nameInputRef}
                    id="expo-event-name"
                    type="text"
                    value={nameDraft}
                    onChange={(e) => {
                      setNameDraft(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="e.g. Subcontracting Fair 2027"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="expo-event-dates"
                    className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700"
                  >
                    <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                    Build / Event / Teardown Dates
                  </label>
                  <input
                    id="expo-event-dates"
                    type="text"
                    value={datesDraft}
                    onChange={(e) => setDatesDraft(e.target.value)}
                    placeholder="e.g. Build: Mar 12–14 · Fair: Mar 15–17"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="expo-event-venue"
                    className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700"
                  >
                    <MapPin className="h-3.5 w-3.5 text-slate-400" />
                    Venue
                  </label>
                  <input
                    id="expo-event-venue"
                    type="text"
                    value={venueDraft}
                    onChange={(e) => setVenueDraft(e.target.value)}
                    placeholder="e.g. Tampere Exhibition & Sports Centre"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                {modalState.mode === "create" && (
                  <div>
                    <label
                      htmlFor="expo-first-hall"
                      className="mb-1 block text-[11px] font-semibold text-slate-700"
                    >
                      First Hall Name
                    </label>
                    <input
                      id="expo-first-hall"
                      type="text"
                      value={firstHallDraft}
                      onChange={(e) => setFirstHallDraft(e.target.value)}
                      placeholder="Hall A"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                )}

                {formError && (
                  <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                    {formError}
                  </p>
                )}
              </div>

              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalState(null)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  {modalState.mode === "create" ? (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      Create Event
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Save Changes
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Delete Event Confirmation Modal */}
      {confirmDeleteEvent &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Delete Exhibition Event"
            onClick={() => setConfirmDeleteEvent(null)}
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl border border-red-200 bg-white p-5 shadow-2xl"
            >
              <div className="mb-3 flex items-center gap-2.5 text-red-700">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50">
                  <Trash2 className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Delete Exhibition Event?
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    This permanently removes the event and its halls.
                  </p>
                </div>
              </div>
              <p className="rounded-lg border border-red-100 bg-red-50/70 px-3 py-2.5 text-xs text-red-900">
                <strong>{confirmDeleteEvent.name}</strong> has{" "}
                <strong>
                  {confirmDeleteEvent.hallCount}{" "}
                  {confirmDeleteEvent.hallCount === 1 ? "hall" : "halls"}
                </strong>{" "}
                and{" "}
                <strong>
                  {confirmDeleteEvent.totalBooths}{" "}
                  {confirmDeleteEvent.totalBooths === 1 ? "booth" : "booths"}
                </strong>
                . Other exhibition events will not be affected.
              </p>
              <div className="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteEvent(null)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteEvent(confirmDeleteEvent.id);
                    setConfirmDeleteEvent(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Event
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
