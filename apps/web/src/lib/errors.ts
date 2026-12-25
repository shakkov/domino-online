import { PASSWORD_MAX, PASSWORD_MIN } from '@domino/contracts'
import { type FailureCode, failureOf } from './api.ts'

const TEXTS: Partial<Record<FailureCode, string>> = {
  UNAUTHORIZED: 'Сессия закончилась. Войдите ещё раз.',
  NICKNAME_TAKEN: 'Этот ник уже занят. Попробуйте другой.',
  INSUFFICIENT_FUNDS: 'Не хватает монет на эту ставку. Выберите ставку меньше.',
  ALREADY_IN_MATCH: 'У вас уже идёт партия. Сначала закончите её.',
  ROOM_NOT_FOUND: 'Такой комнаты нет или она уже закрыта. Проверьте код.',
  ROOM_EXPIRED: 'Комната закрылась: прошло 15 минут. Попросите новый код.',
  ROOM_HOST_AWAY: 'Хозяин стола отошёл. Попросите его вернуться в игру и попробуйте ещё раз.',
  ITEM_NOT_FOR_SALE: 'Этот предмет уже ваш или не продаётся.',
  PLUS_REQUIRED: 'Это входит в подписку «Дубль+».',
  PLUS_CLOSED: 'Оформить подписку пока нельзя: мы готовим оплату.',
  ALREADY_SUBSCRIBED: 'Подписка уже оформлена.',
  BILLING_UNAVAILABLE: 'Сервис оплаты не отвечает. Попробуйте ещё раз чуть позже.',
  PAYMENT_PENDING: 'Прошлая оплата ещё подтверждается. Подождите минуту.',
  COINS_UNAVAILABLE: 'Купить монеты пока нельзя.',
  COINS_LIMIT: 'За 30 дней можно купить монет не больше чем на 100 $.',
  COINS_DEBT: 'Сначала погасите долг за возвращённые монеты в кошельке.',
  REFUND_UNAVAILABLE: 'Вернуть деньги за эту покупку нельзя.',
  REFUND_SPENT: 'Вернуть деньги нельзя: монеты из этого набора уже потрачены.',
  REFUND_LATE: 'Вернуть деньги нельзя: прошло больше 14 дней.',
  ANALYSIS_LIMIT: 'Разборы на сейчас закончились.',
  ANALYSIS_BUSY: 'Уже идут три разбора. Дождитесь, пока закончится хотя бы один.',
  ANALYSIS_UNAVAILABLE: 'В этой партии вы не сделали ни одного хода, разбирать нечего.',
  LOOKS_FULL: 'Свободных мест для наборов больше нет.',
  QUEST_REPLACE_UNAVAILABLE: 'Это задание уже не заменить.',
  RATE_LIMITED: 'Слишком часто. Подождите минуту.',
  OFFLINE: 'Сервер не отвечает. Проверьте связь и попробуйте ещё раз.',
  PASSWORD_TOO_SHORT: `Пароль короче ${PASSWORD_MIN} символов.`,
  PASSWORD_TOO_LONG: `Пароль длиннее ${PASSWORD_MAX} символов.`,
  PASSWORD_TOO_WEAK: 'Слишком простой пароль. Не используйте ник и частые сочетания.',
  INVALID_CREDENTIALS: 'Ник или пароль не подошли. Проверьте раскладку или сбросьте пароль.',
  RECOVERY_FAILED: 'Ник или код не подошли. Код состоит из 16 букв и цифр, дефисы можно не вводить.',
}

export const errorText = (code: FailureCode) => TEXTS[code] ?? 'Что-то пошло не так. Попробуйте ещё раз.'
export const textOf = (e: unknown) => errorText(failureOf(e).code)
