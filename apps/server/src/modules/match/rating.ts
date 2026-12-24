/** Эло: K = 40 в первые 30 партий, затем 20. Очко: 1 за победу, 0.5 за ничью, 0 за поражение. */
export function nextRating(own: number, opponent: number, games: number, score: 0 | 0.5 | 1): number {
  const expected = 1 / (1 + 10 ** ((opponent - own) / 400))
  return Math.max(0, own + Math.round((games < 30 ? 40 : 20) * (score - expected)))
}
