import { levelStep, MAX_LEVEL } from '@domino/contracts'

/** Весь опыт, с которого начинается уровень. После последнего уровня то же для звёзд. */
export function startOf(level: number): number {
  const n = Math.min(level, MAX_LEVEL) - 1
  return 50 * n + 7 * n * (n - 1) + Math.max(0, level - MAX_LEVEL) * levelStep(MAX_LEVEL)
}

export function levelOf(xp: number): number {
  const over = xp - startOf(MAX_LEVEL)
  if (over >= 0) return MAX_LEVEL + Math.floor(over / levelStep(MAX_LEVEL))
  let level = 1
  while (xp >= startOf(level + 1)) level++
  return level
}
