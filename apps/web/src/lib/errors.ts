import { PASSWORD_MAX, PASSWORD_MIN } from '@domino/contracts'
import { type FailureCode, failureOf } from './api.ts'

const TEXTS: Partial<Record<FailureCode, string>> = {
  UNAUTHORIZED: 'Сессия закончилась. Войдите ещё раз.',
  NICKNAME_TAKEN: 'Этот ник уже занят. Попробуйте другой.',
  INSUFFICIENT_FUNDS: 'Не хватает монет на эту ставку. Выберите меньше или пополните баланс.',
  TOPUP_LIMIT_EXCEEDED: 'За последние 24 часа вы добавили 10 000 монет, это предел. Попробуйте позже.',
  TOPUP_FAILED: 'Монеты не добавились. Баланс не изменился, попробуйте ещё раз.',
  ALREADY_IN_MATCH: 'У вас уже идёт партия. Сначала закончите её.',
  ROOM_NOT_FOUND: 'Такой комнаты нет или она уже закрыта. Проверьте код.',
  ROOM_EXPIRED: 'Комната закрылась: прошло 15 минут. Попросите новый код.',
  ROOM_HOST_AWAY: 'Хозяин стола отошёл. Попросите его вернуться в игру и попробуйте ещё раз.',
  RATE_LIMITED: 'Слишком часто. Подождите минуту.',
  OFFLINE: 'Сервер не отвечает. Проверьте связь и попробуйте ещё раз.',
  PASSWORD_TOO_SHORT: `Пароль короче ${PASSWORD_MIN} символов.`,
  PASSWORD_TOO_LONG: `Пароль длиннее ${PASSWORD_MAX} символов.`,
  INVALID_EMAIL: 'Нужен адрес вида name@example.com',
}

export const errorText = (code: FailureCode) => TEXTS[code] ?? 'Что-то пошло не так. Попробуйте ещё раз.'
export const textOf = (e: unknown) => errorText(failureOf(e).code)
