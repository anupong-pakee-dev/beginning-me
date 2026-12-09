/**
 * Feature flags from config (FEATURE_FLAGS env). `allowUsers` lets a flag be tried
 * with a few accounts before turning it on for everyone.
 */
export class FeatureFlags {
  constructor(
    private flags: Record<string, boolean>,
    private allowUsers: Record<string, string[]> = {},
  ) {}

  isEnabled(name: string, userId?: string): boolean {
    if (this.flags[name]) return true;
    return !!userId && (this.allowUsers[name] ?? []).includes(userId);
  }

  enabledFor(userId?: string): string[] {
    const names = new Set([...Object.keys(this.flags), ...Object.keys(this.allowUsers)]);
    return [...names].filter((n) => this.isEnabled(n, userId));
  }
}
