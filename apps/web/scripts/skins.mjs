/**
 * Собирает рисунки скинов и фонов из макета: node apps/web/scripts/skins.mjs
 * Узоры в макете функции, здесь они посчитаны для своей и чужой стороны. @ в разметке это место для своего id.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { runInThisContext } from 'node:vm'

/** Файлы макета написаны для require, а проект на модулях. */
function design(name) {
  const code = readFileSync(new URL(`../../../design/${name}`, import.meta.url), 'utf8')
  const module = { exports: {} }
  runInThisContext(`(module, require) => {${code}\n}`)(module, {})
  return module.exports
}
const { BONES, CHECK, DICE } = design('skins.js')
const { F, defs, css } = design('felts.js')
const out = (name, text) => writeFileSync(new URL(`../src/ui/${name}`, import.meta.url), text)

/** Сундук, сезоны и подписка появятся в своих обновлениях. */
const LATER = ['rar', 'sea', 'plus', 'month', 'sh']
const map = (all, of) =>
  Object.fromEntries(
    Object.entries(all)
      .filter(([, k]) => !LATER.some((field) => field in k))
      .map(([id, k]) => [id, of(k)]),
  )
const skins = {
  felts: Object.fromEntries(
    F.filter(([, , , , o = {}]) => !LATER.some((f) => f in o)).map(([id, name]) => [id, name]),
  ),
  tile: map(BONES, (k) => ({
    name: k.n,
    face: k.face,
    edge: k.edge,
    line: k.line,
    pips: k.pip,
    rim: k.rim,
    texture: k.tx && { size: k.tx[0], svg: k.tx[1] },
    lux: k.lux,
  })),
  checkers: map(CHECK, (k) => ({ name: k.n, mine: k.d('#B4BBDD', false), rival: k.d('#8F1B0A', true) })),
  dice: map(DICE, (k) => ({
    name: k.n,
    rim: k.rim,
    lux: k.lux && { mine: k.lux(false), rival: k.lux(true) },
    mine: k.d('#0E1747'),
    rival: k.d('#fff'),
  })),
}
out('skins.json', `${JSON.stringify(skins, null, 1)}\n`)

// Доска занимает весь экран, поэтому на ней узор не движется.
const patterns = defs.replace(/^.*?<defs>|<\/defs>.*$/gs, '').replace(/<animate[^>]*\/>/g, '')
out(
  'patterns.ts',
  `/** Рисунки фонов для доски нард. Собраны scripts/skins.mjs, руками не править. */\nexport const PATTERNS = \`${patterns}\`\n`,
)

// Живой фон мерцает только в магазине. За столом и для тех, кто просил меньше движения, он тот же, но неподвижный.
const live = [...css.matchAll(/data-felt="(\w+)"\]\{.*?--gx:(url\("[^"]*"\))/g)].filter(([, , url]) =>
  url.includes('%3Canimate'),
)
const still = live.map(([, id, url]) => [id, url.replace(/%3Canimate.*?\/%3E/g, '')])
out(
  '../styles/felts.css',
  `/* Собрано scripts/skins.mjs, руками не править. */
.z {
${still.map(([id, url]) => `  --still-${id}: ${url};`).join('\n')}
}
${still.map(([id]) => `.z .game[data-felt="${id}"],\n.z .game [data-felt="${id}"] {\n  --gx: var(--still-${id});\n}`).join('\n')}
/* Safari на iPhone красит полосы за часами и адресной строкой в фон страницы. */
${F.map(([id, , , [table]]) => `body:has(.game[data-felt="${id}"]) {\n  background: ${table.toLowerCase()};\n}`).join('\n')}
@media (prefers-reduced-motion: reduce) {
${still.map(([id]) => `  .z [data-felt="${id}"] {\n    --gx: var(--still-${id});\n  }`).join('\n')}
}
`,
)
