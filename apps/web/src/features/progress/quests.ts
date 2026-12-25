import type { Quest, TierDone } from '@domino/contracts'
import { coins, days, money, plural } from '../../lib/format.ts'
import type { IconName } from '../../ui/icons.tsx'

/** Слова и картинки заданий и достижений. Условия, цели и награды знает сервер. */

const count = (n: number, one: string, few: string, many: string) =>
  `${money(n)}\u00a0${plural(n, one, few, many)}`
const games = (n: number) => count(n, 'партию', 'партии', 'партий')
const doubles = (n: number) => count(n, 'дубль', 'дубля', 'дублей')
const checkers = (n: number) => count(n, 'шашку', 'шашки', 'шашек')
const pips = (n: number) => count(n, 'очко', 'очка', 'очков')
const rivals = (n: number) => (n === 1 ? 'одним соперником' : `${money(n)}\u00a0разными соперниками`)
/** Один раз не называем: «Снимите четыре шашки за один ход, 3 раза». */
const times = (n: number) => (n > 1 ? `, ${count(n, 'раз', 'раза', 'раз')}` : '')

const QUESTS: Record<string, [IconName, (n: number) => string]> = {
  any: ['play', (n) => `Сыграйте ${games(n)}`],
  d_any: ['tile', (n) => `Сыграйте в домино ${games(n)}`],
  n_any: ['dice', (n) => `Сыграйте в нарды ${games(n)}`],
  d_doubles: ['tile', (n) => `Выложите ${doubles(n)}`],
  n_dice: ['dice', (n) => `Бросьте в нардах ${doubles(n)}`],
  n_off: ['up', (n) => `Снимите с доски ${checkers(n)}`],
  win: ['trophy', (n) => `Выиграйте ${games(n)}`],
  d_win: ['tile', (n) => `Выиграйте в домино ${games(n)}`],
  n_win: ['dice', (n) => `Выиграйте в нарды ${games(n)}`],
  d_pips: ['tile', (n) => `Оставьте соперникам на руках ${pips(n)}`],
  d_dry: ['shield', (n) => `Выиграйте в домино, не беря из базара${times(n)}`],
  n_four: ['up', (n) => `Снимите четыре шашки за один ход${times(n)}`],
  both: ['swap', () => 'Сыграйте и в домино, и в нарды'],
  row: ['flag', (n) => `Доиграйте ${games(n)} подряд, не сдаваясь`],
  h_any: ['user', (n) => `Сыграйте с людьми ${games(n)}`],
  h_win: ['trophy', (n) => `Выиграйте у людей ${games(n)}`],
  h_opp: ['user', (n) => `Сыграйте с ${rivals(n)}`],
  h_streak: ['flame', (n) => (n === 1 ? 'Выиграйте у человека' : `Выиграйте у людей ${games(n)} подряд`)],
  h_dwin: ['tile', (n) => `Выиграйте у людей в домино ${games(n)}`],
  h_nwin: ['dice', (n) => `Выиграйте у людей в нарды ${games(n)}`],
  h_dany: ['tile', (n) => `Сыграйте с людьми в домино ${games(n)}`],
  h_nany: ['dice', (n) => `Сыграйте с людьми в нарды ${games(n)}`],
  w_any: ['play', (n) => `Сыграйте ${games(n)}`],
  w_win: ['trophy', (n) => `Выиграйте ${games(n)}`],
  w_human: ['user', (n) => `Сыграйте с людьми ${games(n)}`],
  w_hwin: ['trophy', (n) => `Выиграйте у людей ${games(n)}`],
  w_days: ['flame', (n) => `Сыграйте в ${days(n)} из семи`],
  w_daily: ['check', (n) => `Выполните ${count(n, 'дневное задание', 'дневных задания', 'дневных заданий')}`],
  w_opp: ['user', (n) => `Сыграйте с ${rivals(n)}`],
  w_both: ['swap', (n) => `Сыграйте в обе игры за один день${times(n)}`],
  w_dwin: ['tile', (n) => `Выиграйте в домино ${games(n)}`],
  w_nwin: ['dice', (n) => `Выиграйте в нарды ${games(n)}`],
  w_doubles: ['tile', (n) => `Выложите ${doubles(n)}`],
  w_pips: ['tile', (n) => `Оставьте соперникам на руках ${pips(n)}`],
  w_dry: ['shield', (n) => `Выиграйте в домино, не беря из базара${times(n)}`],
  w_off: ['up', (n) => `Снимите с доски ${checkers(n)}`],
  w_four: ['up', (n) => `Снимите четыре шашки за один ход${times(n)}`],
  w_edge: ['alert', (n) => `Победите, когда у соперника одна кость${times(n)}`],
  w_close: ['alert', (n) => `Победите, когда у соперника не больше трёх шашек${times(n)}`],
}
/** Сервер мог узнать о новых заданиях раньше, чем обновилась эта страница. */
export function questOf({ questId, target }: Pick<Quest, 'questId' | 'target'>): {
  icon: IconName
  text: string
} {
  const known = Object.hasOwn(QUESTS, questId) ? QUESTS[questId] : undefined
  return known ? { icon: known[0], text: known[1](target) } : { icon: 'check', text: 'Новое задание' }
}

const SERIES: Record<string, [IconName, name: string, condition: string]> = {
  games: ['play', 'За столом', 'Сыграть с людьми'],
  wins: ['trophy', 'Победитель', 'Выиграть у людей'],
  days: ['flame', 'Свой человек', 'Играть в разные дни'],
  opponents: ['user', 'Новые лица', 'Сыграть с разными соперниками'],
  rivals_won: ['trophy', 'Гроза двора', 'Обыграть разных соперников'],
  rooms: ['door', 'Свой стол', 'Сыграть с друзьями в комнате'],
  rematch: ['swap', 'Отыгрался', 'Выиграть реванш после поражения'],
  bots: ['bot', 'Тренировка', 'Выиграть у бота'],
  both: ['swap', 'На два стола', 'Сыграть в обе игры за один день'],
  fair: ['flag', 'До конца', 'Доиграть, не сдаваясь'],
  d_games: ['tile', 'Костяшник', 'Сыграть в домино'],
  d_wins: ['trophy', 'Забойщик', 'Выиграть в домино'],
  d_dry: ['shield', 'Без базара', 'Выиграть, не беря из базара'],
  d_double: ['tile', 'Точка дублем', 'Закончить партию дублем'],
  d_fish: ['flag', 'Рыбак', 'Выиграть рыбой'],
  d_doubles: ['tile', 'Дуплет', 'Выложить дубли'],
  d_pips: ['up', 'Полные руки', 'Оставить соперникам очки на руках'],
  d_come: ['gift', 'Полный базар', 'Выиграть, взяв 5 костей и больше'],
  d_edge: ['alert', 'На последней кости', 'Выиграть, когда у соперника одна кость'],
  d_heavy: ['star', 'Тяжёлая рука', 'Оставить сопернику 40 очков и больше'],
  n_games: ['dice', 'Нардист', 'Сыграть в нарды'],
  n_wins: ['trophy', 'Хозяин доски', 'Выиграть в нарды'],
  n_mars: ['star', 'Марс', 'Выиграть с марсом'],
  n_off: ['up', 'Домой', 'Снять шашки с доски'],
  n_dice: ['dice', 'Дубль за дублем', 'Бросить дубли'],
  n_wall: ['shield', 'Забор', 'Построить шесть пунктов подряд'],
  n_four: ['up', 'Четыре разом', 'Снять 4 шашки за ход'],
  n_close: ['alert', 'На тоненького', 'Выиграть, когда у соперника не больше 3 шашек'],
  n_luckless: ['dice', 'Без везения', 'Выиграть, бросив меньше дублей'],
  streak: ['flame', 'Без поражений', 'Победить людей подряд'],
  day_wins: ['flame', 'Горячий день', 'Победить людей за один день'],
  week_days: ['check', 'Пять из семи', 'Недели, где сыграно 5 дней'],
  daily: ['check', 'Дело дня', 'Выполнить дневные задания'],
  daily_all: ['check', 'День закрыт', 'Закрыть все задания дня'],
  weekly: ['check', 'Дело недели', 'Выполнить недельные задания'],
  weekly_all: ['trophy', 'Неделя закрыта', 'Закрыть все задания недели'],
  bonus: ['gift', 'Каждый день', 'Забрать бонус дня'],
  s_steps: ['up', 'Шаг за шагом', 'Пройти шаги сезонов'],
  s_full: ['trophy', 'До последнего шага', 'Пройти сезон до конца'],
  items: ['felt', 'Ценитель', 'Собрать предметы'],
  sets: ['shop', 'Свой стиль', 'Сыграть со своим скином'],
}
const HIDDEN: Record<string, string> = {
  zero: 'Пустышка на прощание',
  deep: 'Со дна базара',
  heap: 'Полная рука',
  seventy: 'Семьдесят',
  triple: 'Три дубля подряд',
  last_checker: 'Одна осталась',
  double_mars: 'Два марса',
  draw: 'Ничья',
  phoenix: 'Феникс',
  ten_rivals: 'Весь двор',
  new_year: 'С Новым годом',
  return: 'С возвращением',
}
export function seriesOf(id: string): { icon: IconName; name: string; condition: string } {
  const [icon, name, condition] = (Object.hasOwn(SERIES, id) ? SERIES[id] : undefined) ?? [
    'star',
    'Новое достижение',
    '',
  ]
  return { icon, name, condition }
}
export const isHidden = (id: string) => Object.hasOwn(HIDDEN, id)
export const seriesName = ({ series }: { series: string }) =>
  isHidden(series) ? hiddenName(series) : seriesOf(series).name
export const hiddenName = (id: string) =>
  (Object.hasOwn(HIDDEN, id) ? HIDDEN[id] : null) ?? 'Скрытое достижение'

/** «За столом, ступень 3» и «Сыграть с людьми: 50, +50 монет». */
export function tierWords({ series, tier, target, coins: sum }: TierDone): [string, string] {
  const reward = `+${coins(sum)}`
  if (target === null) return [hiddenName(series), `Скрытое достижение, ${reward}`]
  const { name, condition } = seriesOf(series)
  return [`${name}, ступень ${tier}`, `${condition}: ${money(target)}, ${reward}`]
}
