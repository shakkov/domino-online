export const starPath = (cx: number, cy: number, r: number) =>
  `M${Array.from({ length: 16 }, (_, i) => {
    const angle = (i * Math.PI) / 8
    const k = i % 2 ? r * 0.765 : r
    return `${(cx + k * Math.sin(angle)).toFixed(1)} ${(cy - k * Math.cos(angle)).toFixed(1)}`
  }).join('L')}Z`
