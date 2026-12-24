/** Иконки из design/reference.js. */
const PATHS = {
  chart: '<path d="M4 20h16M7 16v-4M12 16V6M17 16V9"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.500"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  shop: '<path d="M5 8h14l1 12H4z"/><path d="M8.500 10.500V7a3.500 3.500 0 017 0v3.500"/>',
  felt: '<path d="M12 3a9 9 0 100 18c1.500 0 2-1 1.500-2.200-.6-1.500.3-2.800 2-2.800H18a3 3 0 003-3c0-5.500-4-10-9-10z"/><path d="M7.500 12v.1M9.500 7.800v.1M14.500 7.800v.1"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 9v.1M15 15v.1M15 9v.1M9 15v.1"/>',
  tile: '<rect x="7" y="2.500" width="10" height="19" rx="2.500"/><path d="M9.500 12h5M12 7v.1M10.500 15.500v.1M13.500 18v.1"/>',
  shield:
    '<path d="M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
  swap: '<path d="M4 9h14l-4-4M20 15H6l4 4"/>',
  play: '<path d="M4 7l8-4 8 4v10l-8 4-8-4z"/><circle cx="12" cy="12" r="2.4"/>',
  wallet:
    '<path d="M4 7h14a2 2 0 012 2v9a2 2 0 01-2 2H6a2 2 0 01-2-2zM4 7a2 2 0 012-3h10v3"/><path d="M15 13.5h2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.1"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  flag: '<path d="M5 21V4h13l-3 4.5 3 4.5H5"/>',
  chat: '<path d="M4 5h16v11H10l-5 4v-4H4z"/>',
  sound: '<path d="M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11"/>',
  book: '<path d="M5 4h12a2 2 0 012 2v14H7a2 2 0 01-2-2zM5 18a2 2 0 012-2h12"/>',
  undo: '<path d="M9 6L4 11l5 5M4 11h10a5 5 0 010 10h-2"/>',
  key: '<circle cx="8" cy="14" r="4"/><path d="M11 11l8-8M15 7l3 3"/>',
  door: '<path d="M6 21V3h12v18M3 21h18M14 12v.1"/>',
  bot: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4M9 13v1M15 13v1"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 7 9-7"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  gift: '<path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-5 0-5-4-2.500-4S12 7 12 7zm0 0c5 0 5-4 2.500-4S12 7 12 7z"/>',
  send: '<path d="M4 12l16-8-6 16-3-7z"/>',
  wifi: '<path d="M3 9a13 13 0 0118 0M6 13a8.500 8.500 0 0112 0M9.500 16.500a4 4 0 015 0M4 3l16 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  more: '<path d="M5 12v.1M12 12v.1M19 12v.1"/>',
  flame: '<path d="M12 3c1 4 6 6 6 11a6 6 0 01-12 0c0-3 2-4 2.500-6.500C11 9 12 6 12 3z"/>',
  star: '<path d="M12 3l2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8z"/>',
  trophy: '<path d="M7 4h10v6a5 5 0 01-10 0zM7 6H4c0 3 1 5 3.500 5M17 6h3c0 3-1 5-3.500 5M12 15v4M8 20h8"/>',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 22, label }: { name: IconName; size?: number; label?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: только постоянные строки из этого файла
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  )
}
