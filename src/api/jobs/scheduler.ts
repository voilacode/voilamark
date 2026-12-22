/**
 * Scheduler: turns due database state into queued jobs. Safe to run from several workers at once
 * because every enqueue uses a dedupe key.
 */
export async function scheduleTick() {
  // Filled in by later modules (publishing, campaigns, inbox sync, discovery schedules, retention).
}
