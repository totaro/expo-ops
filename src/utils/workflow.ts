import type {
  ActiveRole,
  BoothStageCrewMap,
  BoothStatus,
  DetectedBooth,
  HallWorkflowState,
  SequentialTradeKey,
  StageCrewInfo,
  TrackedStageKey,
  TrussStatus,
} from "../types/booth";

export const DEFAULT_CREW_PRESETS: readonly string[] = Array.from(
  { length: 20 },
  (_, i) => `Crew ${i + 1}`
);

const naturalCrewCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function collectKnownCrewNames(
  halls: Array<{ booths: DetectedBooth[]; workflow: HallWorkflowState }>
): { allKnownCrews: string[]; customCrews: string[] } {
  const presetLower = new Set(DEFAULT_CREW_PRESETS.map((p) => p.toLowerCase()));
  const customMap = new Map<string, string>();

  const register = (raw?: string) => {
    const clean = normalizeCrewName(raw);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (presetLower.has(key)) return;
    if (!customMap.has(key)) {
      customMap.set(key, clean);
    }
  };

  for (const hall of halls) {
    register(hall.workflow?.hallMeasurementClaimedBy);
    register(hall.workflow?.hallMeasurementCompletedBy);
    for (const booth of hall.booths) {
      const stageCrew = booth.status?.stageCrew;
      if (!stageCrew) continue;
      for (const key of TRACKED_STAGE_KEYS) {
        const info = stageCrew[key];
        if (!info) continue;
        register(info.claimedBy);
        register(info.completedBy);
      }
    }
  }

  const customCrews = Array.from(customMap.values()).sort((a, b) =>
    naturalCrewCollator.compare(a, b)
  );
  return {
    customCrews,
    allKnownCrews: [...DEFAULT_CREW_PRESETS, ...customCrews],
  };
}

export function countActiveCrewAssignmentsInHall(
  booths: DetectedBooth[]
): Array<{ name: string; count: number }> {
  const counts = new Map<string, { name: string; count: number }>();

  for (const booth of booths) {
    const status = getBoothStatus(booth);
    const seenInBooth = new Set<string>();
    for (const claim of getActiveClaimsForBooth(status)) {
      const key = claim.crew.trim().toLowerCase();
      if (!key || seenInBooth.has(key)) continue;
      seenInBooth.add(key);
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, { name: claim.crew.trim(), count: 1 });
      }
    }
  }

  return Array.from(counts.values()).sort((a, b) =>
    naturalCrewCollator.compare(a.name, b.name)
  );
}

export const TRACKED_STAGE_KEYS: TrackedStageKey[] = [
  "truss",
  "electrical",
  "carpeting",
  "construction",
  "lighting",
  "furniture",
];

export const TRACKED_STAGE_LABELS: Record<TrackedStageKey, string> = {
  truss: "2. Trusses",
  electrical: "3. Electrical",
  carpeting: "4. Carpeting",
  construction: "5. Construction",
  lighting: "6. Lighting",
  furniture: "7. Furniture",
};

export function roleToStageKey(role: ActiveRole): TrackedStageKey | null {
  switch (role) {
    case "overhead_trusses":
      return "truss";
    case "electrical":
    case "carpeting":
    case "construction":
    case "lighting":
    case "furniture":
      return role;
    default:
      return null;
  }
}

export function normalizeCrewName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 48) : undefined;
}

export function normalizeStageCrew(raw: unknown): BoothStageCrewMap | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const obj = raw as Record<string, unknown>;
  const result: BoothStageCrewMap = {};
  let hasAny = false;

  for (const key of TRACKED_STAGE_KEYS) {
    const entry = obj[key];
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const claimedBy = normalizeCrewName(rec.claimedBy);
    const completedBy = normalizeCrewName(rec.completedBy);
    if (claimedBy || completedBy) {
      result[key] = {
        ...(claimedBy ? { claimedBy } : {}),
        ...(completedBy ? { completedBy } : {}),
      };
      hasAny = true;
    }
  }

  return hasAny ? result : undefined;
}

export function getStageCrew(
  status: BoothStatus,
  stage: TrackedStageKey
): StageCrewInfo {
  return status.stageCrew?.[stage] ?? {};
}

export function updateStageCrewMap(
  status: BoothStatus,
  stage: TrackedStageKey,
  patch: Partial<StageCrewInfo>
): BoothStageCrewMap | undefined {
  const next: BoothStageCrewMap = { ...(status.stageCrew ?? {}) };
  const current = next[stage] ?? {};
  const merged: StageCrewInfo = {
    claimedBy:
      "claimedBy" in patch ? normalizeCrewName(patch.claimedBy) : current.claimedBy,
    completedBy:
      "completedBy" in patch
        ? normalizeCrewName(patch.completedBy)
        : current.completedBy,
  };

  if (merged.claimedBy || merged.completedBy) {
    next[stage] = {
      ...(merged.claimedBy ? { claimedBy: merged.claimedBy } : {}),
      ...(merged.completedBy ? { completedBy: merged.completedBy } : {}),
    };
  } else {
    delete next[stage];
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

export function isStageCompletedValue(
  status: BoothStatus,
  stage: TrackedStageKey
): boolean {
  if (stage === "construction") {
    return (
      status.construction === "completed" ||
      status.construction === "built_missing_graphics"
    );
  }
  return status[stage] === "completed";
}

export function getActiveClaimsForBooth(
  status: BoothStatus
): Array<{ stage: TrackedStageKey; crew: string }> {
  const claims: Array<{ stage: TrackedStageKey; crew: string }> = [];
  for (const stage of TRACKED_STAGE_KEYS) {
    if (isStageCompletedValue(status, stage)) continue;
    const crew = status.stageCrew?.[stage]?.claimedBy;
    if (crew) claims.push({ stage, crew });
  }
  return claims;
}

export function doesBoothMatchCrew(
  booth: DetectedBooth,
  role: ActiveRole,
  crewName: string
): boolean {
  const target = crewName.trim().toLowerCase();
  if (!target) return false;
  const status = getBoothStatus(booth);

  if (role === "hall_measurement") {
    return false;
  }

  const stageKey = roleToStageKey(role);
  if (stageKey) {
    if (isStageCompletedValue(status, stageKey)) return false;
    const claimedBy = status.stageCrew?.[stageKey]?.claimedBy;
    return Boolean(claimedBy && claimedBy.trim().toLowerCase() === target);
  }

  // Supervisor matches any active claim for that crew
  return getActiveClaimsForBooth(status).some(
    (c) => c.crew.trim().toLowerCase() === target
  );
}

export const ROLE_OPTIONS: Array<{ value: ActiveRole; label: string; shortLabel: string }> = [
  { value: "supervisor", label: "Supervisor", shortLabel: "Supervisor" },
  { value: "hall_measurement", label: "1. Hall Measurement", shortLabel: "1. Measure" },
  { value: "overhead_trusses", label: "2. Overhead Trusses", shortLabel: "2. Trusses" },
  { value: "electrical", label: "3. Electrical", shortLabel: "3. Electrical" },
  { value: "carpeting", label: "4. Carpeting", shortLabel: "4. Carpeting" },
  { value: "construction", label: "5. Construction", shortLabel: "5. Construction" },
  { value: "lighting", label: "6. Lighting", shortLabel: "6. Lighting" },
  { value: "furniture", label: "7. Furniture", shortLabel: "7. Furniture" },
];

export const DEFAULT_WORKFLOW_STATE: HallWorkflowState = {
  hallMeasurementCompleted: false,
  trussAccessMode: "strict",
};

export function createDefaultBoothStatus(): BoothStatus {
  return {
    truss: "pending",
    electrical: "pending",
    carpeting: "pending",
    construction: "pending",
    lighting: "pending",
    furniture: "pending",
    hasBlocker: false,
    blockerNote: "",
  };
}

export function normalizeBoothStatus(raw: unknown): BoothStatus {
  const defaults = createDefaultBoothStatus();
  if (!raw || typeof raw !== "object") return defaults;
  const obj = raw as Record<string, unknown>;

  const truss: TrussStatus =
    obj.truss === "completed" || obj.truss === "danger_zone" ? obj.truss : "pending";
  const electrical = obj.electrical === "completed" ? "completed" : "pending";
  const carpeting = obj.carpeting === "completed" ? "completed" : "pending";
  const construction =
    obj.construction === "completed" || obj.construction === "built_missing_graphics"
      ? obj.construction
      : "pending";
  const lighting = obj.lighting === "completed" ? "completed" : "pending";
  const furniture = obj.furniture === "completed" ? "completed" : "pending";

  const stageCrew = normalizeStageCrew(obj.stageCrew);

  return {
    truss,
    electrical,
    carpeting,
    construction,
    lighting,
    furniture,
    ...(stageCrew ? { stageCrew } : {}),
    hasBlocker: Boolean(obj.hasBlocker),
    blockerNote: typeof obj.blockerNote === "string" ? obj.blockerNote : "",
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : undefined,
  };
}

export function getBoothStatus(booth: DetectedBooth): BoothStatus {
  return booth.status ? normalizeBoothStatus(booth.status) : createDefaultBoothStatus();
}

export function normalizeBoothRecord(booth: DetectedBooth): DetectedBooth {
  return {
    booth_number: booth.booth_number.trim() || "NEW",
    box_2d: [...booth.box_2d] as [number, number, number, number],
    status: normalizeBoothStatus(booth.status),
  };
}

export interface StageUnlockInfo {
  unlocked: boolean;
  reason?: string;
  openHallWarning: boolean;
  isDangerZone: boolean;
}

export function getStageUnlockInfo(
  status: BoothStatus,
  stage: SequentialTradeKey | "overhead_trusses",
  workflow: HallWorkflowState
): StageUnlockInfo {
  const isDangerZone = status.truss === "danger_zone";

  if (!workflow.hallMeasurementCompleted) {
    return {
      unlocked: false,
      reason: "Waiting for 1. Hall Layout & Measurement to be marked Completed.",
      openHallWarning: false,
      isDangerZone,
    };
  }

  if (stage === "overhead_trusses") {
    return {
      unlocked: true,
      openHallWarning: false,
      isDangerZone,
    };
  }

  if (isDangerZone) {
    return {
      unlocked: false,
      reason: "Hard safety lock: booth is marked Active Lift / Danger Zone.",
      openHallWarning: false,
      isDangerZone: true,
    };
  }

  const trussCleared = status.truss === "completed";
  const openHallUnlocked = !trussCleared && workflow.trussAccessMode === "open_hall";
  const hasTrussAccess = trussCleared || openHallUnlocked;

  if (stage === "electrical") {
    if (!hasTrussAccess) {
      return {
        unlocked: false,
        reason:
          "Waiting for 2. Overhead Trusses to complete in this zone (or Supervisor Open Hall override).",
        openHallWarning: false,
        isDangerZone: false,
      };
    }
    return {
      unlocked: true,
      openHallWarning: openHallUnlocked,
      isDangerZone: false,
    };
  }

  if (stage === "carpeting") {
    if (status.electrical !== "completed") {
      return {
        unlocked: false,
        reason: "Requires 3. Electrical Cabling to be completed first.",
        openHallWarning: openHallUnlocked,
        isDangerZone: false,
      };
    }
    return {
      unlocked: true,
      openHallWarning: openHallUnlocked,
      isDangerZone: false,
    };
  }

  if (stage === "construction") {
    if (status.carpeting !== "completed") {
      return {
        unlocked: false,
        reason: "Requires 4. Carpeting to be completed first.",
        openHallWarning: openHallUnlocked,
        isDangerZone: false,
      };
    }
    return {
      unlocked: true,
      openHallWarning: openHallUnlocked,
      isDangerZone: false,
    };
  }

  if (stage === "lighting") {
    const constructionReady =
      status.construction === "built_missing_graphics" ||
      status.construction === "completed";
    if (!constructionReady) {
      return {
        unlocked: false,
        reason:
          "Requires 5. Booth Construction to be Built (Graphics Pending or Completed).",
        openHallWarning: openHallUnlocked,
        isDangerZone: false,
      };
    }
    return {
      unlocked: true,
      openHallWarning: openHallUnlocked,
      isDangerZone: false,
    };
  }

  // Stage 7: Furniture (non-critical, unlocked once Stage 4 Carpeting is done)
  if (status.carpeting !== "completed") {
    return {
      unlocked: false,
      reason: "Requires 4. Carpeting to be completed first.",
      openHallWarning: openHallUnlocked,
      isDangerZone: false,
    };
  }

  return {
    unlocked: true,
    openHallWarning: openHallUnlocked,
    isDangerZone: false,
  };
}

export type BoothVisualCategory =
  | "locked"
  | "ready"
  | "completed"
  | "completed_partial"
  | "blocked"
  | "danger"
  | "in_progress";

export interface BoothVisualState {
  category: BoothVisualCategory;
  fill: string;
  hoverFill: string;
  stroke: string;
  strokeDasharray?: string;
  statusLabel: string;
  openHallWarning: boolean;
  hasBlocker: boolean;
  isDangerZone: boolean;
  claimedBy?: string;
  completedBy?: string;
}

const COLORS = {
  locked: {
    fill: "rgba(148, 163, 184, 0.32)",
    hoverFill: "rgba(148, 163, 184, 0.48)",
    stroke: "#64748B",
  },
  ready: {
    fill: "rgba(245, 158, 11, 0.30)",
    hoverFill: "rgba(245, 158, 11, 0.48)",
    stroke: "#D97706",
  },
  completed: {
    fill: "rgba(22, 163, 74, 0.30)",
    hoverFill: "rgba(22, 163, 74, 0.46)",
    stroke: "#15803D",
  },
  completedPartial: {
    fill: "rgba(34, 197, 94, 0.25)",
    hoverFill: "rgba(34, 197, 94, 0.42)",
    stroke: "#15803D",
  },
  danger: {
    fill: "rgba(220, 38, 38, 0.38)",
    hoverFill: "rgba(220, 38, 38, 0.54)",
    stroke: "#B91C1C",
  },
  blocked: {
    fill: "rgba(239, 68, 68, 0.32)",
    hoverFill: "rgba(239, 68, 68, 0.48)",
    stroke: "#DC2626",
  },
  inProgress: {
    fill: "rgba(37, 99, 235, 0.24)",
    hoverFill: "rgba(37, 99, 235, 0.40)",
    stroke: "#2563EB",
  },
};

export function isBoothFullyCompleted(
  status: BoothStatus,
  workflow: HallWorkflowState
): boolean {
  return (
    workflow.hallMeasurementCompleted &&
    status.truss === "completed" &&
    status.electrical === "completed" &&
    status.carpeting === "completed" &&
    status.construction === "completed" &&
    status.lighting === "completed" &&
    status.furniture === "completed"
  );
}

export function getBoothVisualState(
  booth: DetectedBooth,
  role: ActiveRole,
  workflow: HallWorkflowState
): BoothVisualState {
  const status = getBoothStatus(booth);
  const isDangerZone = status.truss === "danger_zone";
  const hasBlocker = status.hasBlocker;
  const openHallActive =
    workflow.hallMeasurementCompleted &&
    workflow.trussAccessMode === "open_hall" &&
    status.truss !== "completed" &&
    !isDangerZone;

  // Hall Measurement role
  if (role === "hall_measurement") {
    if (workflow.hallMeasurementCompleted) {
      return {
        category: "completed",
        ...COLORS.completed,
        statusLabel: workflow.hallMeasurementCompletedBy
          ? `Measured · ${workflow.hallMeasurementCompletedBy}`
          : "Hall Measured",
        openHallWarning: false,
        hasBlocker,
        isDangerZone,
        completedBy: workflow.hallMeasurementCompletedBy,
      };
    }
    if (workflow.hallMeasurementClaimedBy) {
      return {
        category: "in_progress",
        ...COLORS.inProgress,
        statusLabel: `In Progress · ${workflow.hallMeasurementClaimedBy}`,
        openHallWarning: false,
        hasBlocker,
        isDangerZone,
        claimedBy: workflow.hallMeasurementClaimedBy,
      };
    }
    return {
      category: "ready",
      ...COLORS.ready,
      statusLabel: "Measurement Pending",
      openHallWarning: false,
      hasBlocker,
      isDangerZone,
    };
  }

  // Overhead Trusses role
  if (role === "overhead_trusses") {
    const trussCrew = getStageCrew(status, "truss");
    if (isDangerZone) {
      return {
        category: "danger",
        ...COLORS.danger,
        statusLabel: "Active Lift / Danger Zone",
        openHallWarning: false,
        hasBlocker,
        isDangerZone: true,
        claimedBy: trussCrew.claimedBy,
      };
    }
    if (status.truss === "completed") {
      return {
        category: hasBlocker ? "blocked" : "completed",
        ...(hasBlocker ? COLORS.blocked : COLORS.completed),
        statusLabel: hasBlocker
          ? "Blocker Reported"
          : trussCrew.completedBy
            ? `Done · ${trussCrew.completedBy}`
            : "Truss Completed",
        openHallWarning: false,
        hasBlocker,
        isDangerZone: false,
        completedBy: trussCrew.completedBy,
      };
    }
    if (hasBlocker) {
      return {
        category: "blocked",
        ...COLORS.blocked,
        statusLabel: "Blocker Reported",
        openHallWarning: false,
        hasBlocker: true,
        isDangerZone: false,
        claimedBy: trussCrew.claimedBy,
      };
    }
    if (!workflow.hallMeasurementCompleted) {
      return {
        category: "locked",
        ...COLORS.locked,
        statusLabel: "Waiting for Hall Measurement",
        openHallWarning: false,
        hasBlocker: false,
        isDangerZone: false,
      };
    }
    if (trussCrew.claimedBy) {
      return {
        category: "in_progress",
        ...COLORS.inProgress,
        statusLabel: `In Progress · ${trussCrew.claimedBy}`,
        openHallWarning: false,
        hasBlocker: false,
        isDangerZone: false,
        claimedBy: trussCrew.claimedBy,
      };
    }
    return {
      category: "ready",
      ...COLORS.ready,
      statusLabel: "Truss Pending",
      openHallWarning: false,
      hasBlocker: false,
      isDangerZone: false,
    };
  }

  // Supervisor role — overall booth status
  if (role === "supervisor") {
    if (isDangerZone) {
      return {
        category: "danger",
        ...COLORS.danger,
        statusLabel: "Active Lift / Danger Zone",
        openHallWarning: false,
        hasBlocker,
        isDangerZone: true,
      };
    }
    if (hasBlocker) {
      return {
        category: "blocked",
        ...COLORS.blocked,
        statusLabel: "Blocker Reported",
        openHallWarning: openHallActive,
        hasBlocker: true,
        isDangerZone: false,
      };
    }
    if (!workflow.hallMeasurementCompleted) {
      return {
        category: "locked",
        ...COLORS.locked,
        statusLabel: "Hall Measurement Pending",
        openHallWarning: false,
        hasBlocker: false,
        isDangerZone: false,
      };
    }
    if (isBoothFullyCompleted(status, workflow)) {
      return {
        category: "completed",
        ...COLORS.completed,
        statusLabel: "All Stages Complete",
        openHallWarning: false,
        hasBlocker: false,
        isDangerZone: false,
      };
    }
    const activeClaims = getActiveClaimsForBooth(status);
    const uniqueClaimCrews = Array.from(new Set(activeClaims.map((c) => c.crew)));
    const claimTag =
      uniqueClaimCrews.length === 1
        ? uniqueClaimCrews[0]
        : uniqueClaimCrews.length > 1
          ? `${uniqueClaimCrews.length} crews`
          : undefined;

    if (activeClaims.length > 0) {
      return {
        category: "in_progress",
        ...COLORS.inProgress,
        statusLabel: `In Progress · ${claimTag}`,
        openHallWarning: openHallActive,
        hasBlocker: false,
        isDangerZone: false,
        claimedBy: claimTag,
      };
    }

    if (status.construction === "built_missing_graphics") {
      return {
        category: "completed_partial",
        ...COLORS.completedPartial,
        strokeDasharray: "6 3",
        statusLabel: "Built – Graphics Pending",
        openHallWarning: openHallActive,
        hasBlocker: false,
        isDangerZone: false,
      };
    }
    const anyDone =
      status.truss === "completed" ||
      status.electrical === "completed" ||
      status.carpeting === "completed" ||
      status.construction === "completed" ||
      status.lighting === "completed" ||
      status.furniture === "completed";

    if (anyDone) {
      return {
        category: "in_progress",
        ...COLORS.inProgress,
        statusLabel: "In Progress",
        openHallWarning: openHallActive,
        hasBlocker: false,
        isDangerZone: false,
      };
    }
    return {
      category: "ready",
      ...COLORS.ready,
      statusLabel: "Ready to Start",
      openHallWarning: openHallActive,
      hasBlocker: false,
      isDangerZone: false,
    };
  }

  // Sequential Trade Roles (Stages 3–7)
  const unlock = getStageUnlockInfo(status, role, workflow);
  const stageVal = status[role];
  const stageCrew = getStageCrew(status, role);

  if (isDangerZone) {
    return {
      category: "danger",
      ...COLORS.danger,
      statusLabel: "Active Lift / Danger Zone",
      openHallWarning: false,
      hasBlocker,
      isDangerZone: true,
      claimedBy: stageCrew.claimedBy,
    };
  }

  if (hasBlocker) {
    return {
      category: "blocked",
      ...COLORS.blocked,
      statusLabel: "Blocker Reported",
      openHallWarning: unlock.openHallWarning,
      hasBlocker: true,
      isDangerZone: false,
      claimedBy: stageCrew.claimedBy,
    };
  }

  if (role === "construction" && stageVal === "built_missing_graphics") {
    return {
      category: "completed_partial",
      ...COLORS.completedPartial,
      strokeDasharray: "6 3",
      statusLabel: stageCrew.completedBy
        ? `No Graphics · ${stageCrew.completedBy}`
        : "Built – Graphics Pending",
      openHallWarning: unlock.openHallWarning,
      hasBlocker: false,
      isDangerZone: false,
      completedBy: stageCrew.completedBy,
    };
  }

  if (stageVal === "completed") {
    return {
      category: "completed",
      ...COLORS.completed,
      statusLabel: stageCrew.completedBy
        ? `Done · ${stageCrew.completedBy}`
        : "Completed",
      openHallWarning: unlock.openHallWarning,
      hasBlocker: false,
      isDangerZone: false,
      completedBy: stageCrew.completedBy,
    };
  }

  if (!unlock.unlocked) {
    return {
      category: "locked",
      ...COLORS.locked,
      statusLabel: "Locked",
      openHallWarning: false,
      hasBlocker: false,
      isDangerZone: false,
    };
  }

  if (stageCrew.claimedBy) {
    return {
      category: "in_progress",
      ...COLORS.inProgress,
      statusLabel: `In Progress · ${stageCrew.claimedBy}`,
      openHallWarning: unlock.openHallWarning,
      hasBlocker: false,
      isDangerZone: false,
      claimedBy: stageCrew.claimedBy,
    };
  }

  return {
    category: "ready",
    ...COLORS.ready,
    statusLabel: "Ready",
    openHallWarning: unlock.openHallWarning,
    hasBlocker: false,
    isDangerZone: false,
  };
}

export interface HallProgressSummary {
  totalBooths: number;
  blockerCount: number;
  dangerZoneCount: number;
  graphicsPendingCount: number;
  stages: Array<{
    key: string;
    label: string;
    completedCount: number;
    pct: number;
  }>;
  overallPct: number;
}

export function computeHallProgress(
  booths: DetectedBooth[],
  workflow: HallWorkflowState
): HallProgressSummary {
  const total = booths.length;
  let trussDone = 0;
  let elecDone = 0;
  let carpetDone = 0;
  let buildDone = 0;
  let graphicsPending = 0;
  let lightDone = 0;
  let furnDone = 0;
  let blockerCount = 0;
  let dangerZoneCount = 0;

  for (const booth of booths) {
    const s = getBoothStatus(booth);
    if (s.truss === "completed") trussDone++;
    if (s.truss === "danger_zone") dangerZoneCount++;
    if (s.electrical === "completed") elecDone++;
    if (s.carpeting === "completed") carpetDone++;
    if (s.construction === "completed") {
      buildDone++;
    } else if (s.construction === "built_missing_graphics") {
      graphicsPending++;
      buildDone += 0.5;
    }
    if (s.lighting === "completed") lightDone++;
    if (s.furniture === "completed") furnDone++;
    if (s.hasBlocker) blockerCount++;
  }

  const pct = (count: number) => (total === 0 ? 0 : Math.round((count / total) * 100));

  const stages = [
    {
      key: "measure",
      label: "1. Measure",
      completedCount: workflow.hallMeasurementCompleted ? total : 0,
      pct: workflow.hallMeasurementCompleted ? 100 : 0,
    },
    { key: "truss", label: "2. Truss", completedCount: trussDone, pct: pct(trussDone) },
    { key: "electrical", label: "3. Elec", completedCount: elecDone, pct: pct(elecDone) },
    { key: "carpeting", label: "4. Carpet", completedCount: carpetDone, pct: pct(carpetDone) },
    {
      key: "construction",
      label: "5. Build",
      completedCount: Math.round(buildDone),
      pct: pct(buildDone),
    },
    { key: "lighting", label: "6. Light", completedCount: lightDone, pct: pct(lightDone) },
    { key: "furniture", label: "7. Furn", completedCount: furnDone, pct: pct(furnDone) },
  ];

  const overallPct =
    stages.reduce((acc, s) => acc + s.pct, 0) / Math.max(1, stages.length);

  return {
    totalBooths: total,
    blockerCount,
    dangerZoneCount,
    graphicsPendingCount: graphicsPending,
    stages,
    overallPct: Math.round(overallPct),
  };
}

export interface MultiHallProgressSummary<T> {
  totalHalls: number;
  totalBooths: number;
  totalBlockers: number;
  totalDangerZones: number;
  totalGraphicsPending: number;
  overallPct: number;
  perHall: Array<{ hall: T; progress: HallProgressSummary }>;
}

export function summarizeHallsProgress<
  T extends { booths: DetectedBooth[]; workflow: HallWorkflowState },
>(halls: T[]): MultiHallProgressSummary<T> {
  let totalBooths = 0;
  let totalBlockers = 0;
  let totalDangerZones = 0;
  let totalGraphicsPending = 0;
  let weightedCompletionSum = 0;
  let totalWeight = 0;

  const perHall = halls.map((hall) => {
    const progress = computeHallProgress(hall.booths, hall.workflow);
    totalBooths += progress.totalBooths;
    totalBlockers += progress.blockerCount;
    totalDangerZones += progress.dangerZoneCount;
    totalGraphicsPending += progress.graphicsPendingCount;
    const weight = Math.max(1, progress.totalBooths);
    weightedCompletionSum += progress.overallPct * weight;
    totalWeight += weight;
    return { hall, progress };
  });

  return {
    totalHalls: halls.length,
    totalBooths,
    totalBlockers,
    totalDangerZones,
    totalGraphicsPending,
    overallPct:
      totalWeight === 0 ? 0 : Math.round(weightedCompletionSum / totalWeight),
    perHall,
  };
}
