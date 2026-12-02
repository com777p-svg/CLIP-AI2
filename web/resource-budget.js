/**
 * Resource-aware task planning for CLIP AI.
 * This module plans bounded execution; it does not start remote workers.
 */
export const DEFAULT_RESOURCE_POLICY = Object.freeze({
  maxConcurrentTasks: 2,
  maxReservedRamMb: 1024,
  maxSingleTaskRamMb: 768,
  safetyReserveRamMb: 512
});

export function createResourcePlan({
  availableRamMb,
  taskRamMb,
  taskKind = "generic",
  policy = DEFAULT_RESOURCE_POLICY,
  userDeviceOptIn = false,
  userDeviceRamMb = 0
}) {
  const available = Number(availableRamMb);
  const requested = Number(taskRamMb);
  if (!Number.isFinite(available) || available < 0) throw new TypeError("availableRamMb must be non-negative.");
  if (!Number.isFinite(requested) || requested <= 0) throw new TypeError("taskRamMb must be positive.");

  const reserve = Math.max(0, Number(policy.safetyReserveRamMb) || 0);
  const usable = Math.max(0, available - reserve);
  const maxTask = Math.max(1, Number(policy.maxSingleTaskRamMb) || 1);
  const serverCanRun = requested <= maxTask && requested <= usable;
  const deviceUsable = userDeviceOptIn && Number.isFinite(Number(userDeviceRamMb))
    ? Math.max(0, Number(userDeviceRamMb) - reserve)
    : 0;
  const deviceCanRun = userDeviceOptIn && deviceUsable >= requested;

  let executionTarget = "defer-or-reduce";
  let reason = "Not enough safe RAM is available for this task or even a smaller chunk.";
  if (serverCanRun) {
    executionTarget = "server-worker";
    reason = "Task fits the server's safe per-task RAM budget.";
  } else if (deviceCanRun) {
    executionTarget = "user-device-opt-in";
    reason = "Task may run on the user's device after explicit consent.";
  } else if (requested > maxTask && (usable > 0 || deviceUsable > 0)) {
    executionTarget = "split-task";
    reason = "The full task exceeds the per-worker memory ceiling; split it into smaller chunks that fit measured safe RAM.";
  }

  return {
    taskKind: String(taskKind),
    requestedRamMb: requested,
    availableRamMb: available,
    protectedReserveRamMb: reserve,
    serverUsableRamMb: usable,
    maxSingleTaskRamMb: maxTask,
    executionTarget,
    reason,
    concurrentTaskLimit: Math.max(1, Math.floor(Number(policy.maxConcurrentTasks) || 1)),
    note: "Estimates only. A production worker must measure actual memory, enforce hard limits, and stop safely on pressure."
  };
}

export function splitIntoTimeChunks(durationSeconds, {
  chunkSeconds = 120,
  overlapSeconds = 2
} = {}) {
  const duration = Number(durationSeconds);
  const chunk = Number(chunkSeconds);
  const overlap = Number(overlapSeconds);
  if (!Number.isFinite(duration) || duration < 0) throw new TypeError("durationSeconds must be non-negative.");
  if (!Number.isFinite(chunk) || chunk <= 0) throw new TypeError("chunkSeconds must be positive.");
  if (!Number.isFinite(overlap) || overlap < 0 || overlap >= chunk) {
    throw new TypeError("overlapSeconds must be non-negative and smaller than chunkSeconds.");
  }
  const result = [];
  for (let start = 0; start < duration; start += chunk - overlap) {
    const end = Math.min(duration, start + chunk);
    result.push({ index: result.length, start, end, durationSeconds: end - start });
    if (end === duration) break;
  }
  return result;
}
