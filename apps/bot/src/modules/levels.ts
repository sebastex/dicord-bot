/**
 * XP curve and level maths.
 *
 * Total XP to reach level L is `50 * L * (L + 1)`:
 *   level 1 = 100, level 2 = 300, level 3 = 600, level 10 = 5,500
 *
 * A closed form (rather than a per-level table) means levels can be derived
 * from a raw XP value in one step, which matters because the leaderboard sorts
 * on XP and never stores level as the source of truth.
 */

export function totalXpForLevel(level: number): number {
  if (level <= 0) return 0;
  return 50 * level * (level + 1);
}

/** Highest level fully paid for by `xp`. Inverse of `totalXpForLevel`. */
export function levelFromXp(xp: number): number {
  if (xp < 100) return 0;
  // Solving 50L² + 50L − xp = 0 for positive L.
  return Math.floor((-50 + Math.sqrt(2500 + 200 * xp)) / 100);
}

/** XP still needed for the next level, and progress within the current one. */
export function levelProgress(xp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  intoLevel: number;
  neededForLevel: number;
  remaining: number;
  percent: number;
} {
  const level = levelFromXp(xp);
  const currentLevelXp = totalXpForLevel(level);
  const nextLevelXp = totalXpForLevel(level + 1);
  const neededForLevel = nextLevelXp - currentLevelXp;
  const intoLevel = xp - currentLevelXp;

  return {
    level,
    currentLevelXp,
    nextLevelXp,
    intoLevel,
    neededForLevel,
    remaining: nextLevelXp - xp,
    percent: neededForLevel === 0 ? 0 : Math.floor((intoLevel / neededForLevel) * 100),
  };
}

/** Role rewards newly unlocked by crossing from `fromLevel` to `toLevel`. */
export function rolesEarned(
  rewards: { level: number; roleId: string }[],
  fromLevel: number,
  toLevel: number,
): string[] {
  return rewards
    .filter((reward) => reward.level > fromLevel && reward.level <= toLevel)
    .map((reward) => reward.roleId);
}

/** Substitutes the placeholders documented in the dashboard's level-up field. */
export function formatLevelUpMessage(
  template: string,
  vars: { user: string; level: number; xp: number },
): string {
  return template
    .replaceAll("{user}", vars.user)
    .replaceAll("{level}", String(vars.level))
    .replaceAll("{xp}", String(vars.xp));
}
