import type { FinishReason, Game, MatchFinished, Outcome, Player } from '@domino/contracts'

export const GAME_NAME: Record<Game, string> = { domino: 'Домино', nardy: 'Нарды' }
export const GAME_FULL: Record<Game, string> = { domino: 'Домино', nardy: 'Длинные нарды' }

/** Подпись партии в списках: «Победа», «Рыба, проигрыш», «Марс, победа». */
export function resultLabel(m: { outcome: Outcome; reason: FinishReason; mars: boolean }): string {
  const { outcome, reason, mars } = m
  if (outcome === 'draw') return 'Ничья'
  if (mars) return outcome === 'win' ? 'Марс, победа' : 'Марс, проигрыш'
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
export function resultText(result: MatchFinished, opponent: Player) {
  const { game, outcome, reason, mode } = result
  const bot = mode === 'bot'
  const nardy = game === 'nardy'
  if (outcome === 'draw') {
    if (nardy)
      return { title: 'Ничья', note: bot ? 'Ни у кого нет ходов' : 'Ни у кого нет ходов, ставки вернулись' }
    return { title: 'Рыба, ничья', note: bot ? 'Очков поровну' : 'Очков поровну, ставки вернулись' }
  }
  const rival = opponent.kind === 'bot' ? 'Бот' : 'Соперник'
  if (outcome === 'win') {
    if (nardy && result.mars) {
      const note = `${rival} не успел снять ни одной шашки.`
      return { title: 'Марс!', note: bot ? note : `${note} Банк обычный, марс идёт в статистику` }
    }
    if (reason === 'blocked') {
      return {
        title: bot ? 'Рыба! Вы выиграли' : 'Рыба! Банк ваш',
        note: 'Ходов больше нет, у вас меньше очков',
      }
    }
    const note = {
      out: nardy ? 'Все ваши шашки сняты с доски' : 'Все кости выложены',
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
    out: !nardy
      ? `${rival} первым выложил все кости`
      : result.mars
        ? 'Вы не успели снять ни одной шашки, это марс'
        : `${rival} первым снял все шашки`,
    resign: 'Вы сдались',
    disconnect: 'Вы не вернулись за стол вовремя',
  }[reason]
  return { title: 'В этот раз не вышло', note }
}
