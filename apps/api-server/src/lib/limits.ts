export function startOfUtcMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

export function startOfNextUtcMonth(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0),
  );
}

export function secondsUntilNextUtcMonth(now: Date): number {
  return Math.max(1, Math.ceil((startOfNextUtcMonth(now).getTime() - now.getTime()) / 1000));
}
