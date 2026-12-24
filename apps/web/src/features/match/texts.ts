import type { FinishReason, MatchMode, Outcome, Player } from '@domino/contracts'

/** Подпись партии в списках: «Победа», «Рыба, проигрыш», «Соперник сдался». */
export function resultLabel(outcome: Outcome, reason: FinishReason): string {
  if (outcome === 'draw') return 'Ничья'
  const [win, loss] = {
    out: ['Победа', 'Проигрыш'],
    blocked: ['Рыба, победа', 'Рыба, проигрыш'],
    resign: ['Соперник сдался', 'Вы сдались'],
    timeout: ['Победа по времени', 'Вышло время'],
    disconnect: ['Соперник не вернулся', 'Вы не вернулись'],
  }[reason] as [string, string]
  return outcome === 'win' ? win : loss
}

/** Заголовок и пояснение в окне итога. */
export function resultText(outcome: Outcome, reason: FinishReason, mode: MatchMode, opponent: Player) {
  const bot = mode === 'bot'
  if (outcome === 'draw') {
    return { title: 'Рыба, ничья', note: bot ? 'Очков поровну' : 'Очков поровну, ставки вернулись' }
  }
  const rival = opponent.kind === 'bot' ? 'Бот' : 'Соперник'
  if (outcome === 'win') {
    if (reason === 'blocked') {
      return {
        title: bot ? 'Рыба! Вы выиграли' : 'Рыба! Банк ваш',
        note: 'Ходов больше нет, у вас меньше очков',
      }
    }
    const note = {
      out: 'Все кости выложены',
      resign: 'Соперник сдался',
      timeout: 'У соперника вышло время',
      disconnect: 'Соперник не вернулся за стол вовремя',
    }[reason]
    return { title: 'Вы выиграли', note }
  }
  if (reason === 'blocked') {
    return {
      title: bot ? 'Рыба в пользу бота' : 'Рыба в пользу соперника',
      note: 'Ходов больше нет, у вас больше очков',
    }
  }
  if (reason === 'timeout') return { title: 'Время вышло', note: 'Закончились и 30 секунд хода, и запас' }
  const note = {
    out: `${rival} первым выложил все кости`,
    resign: 'Вы сдались',
    disconnect: 'Вы не вернулись за стол вовремя',
  }[reason]
  return { title: 'В этот раз не вышло', note }
}
