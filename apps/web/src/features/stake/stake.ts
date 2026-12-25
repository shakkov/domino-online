import { MAX_STAKE, MIN_STAKE, STAKES, type Stake } from '@domino/contracts'
import { useEffect, useState } from 'react'
import { isWhole } from '../../lib/format.ts'
import { useSettings } from '../../lib/settings.ts'

/** Готовая ставка по карману: желаемая или ближайшая снизу. */
export const affordable = (wanted: number, balance: number): Stake | null =>
  STAKES.findLast((s) => s <= wanted && s <= balance) ?? null
export const isReady = (stake: number) => STAKES.some((s) => s === stake)

export type OwnProblem = 'whole' | 'small' | 'big' | 'poor'
/** Ошибку показываем, когда игрок перестал печатать, а не на первой же цифре. */
const TYPING_MS = 600

/** Что выбрано: готовая ставка, своя сумма или ещё ничего. */
export type StakeStart = { stake: number; own: boolean }

/** Выбор ставки вместе с полем для своей суммы. Одинаков в лобби и в комнате. */
export function useStake(balance: number, start: StakeStart) {
  const savedOwn = useSettings((s) => s.ownStake)
  const [own, setOwn] = useState(start.own)
  // Пока игрок не выбрал сам, обычная ставка может уточниться: её подсказывает история партий.
  const [picked, setPicked] = useState<number | null>(null)
  const ready = picked ?? start.stake
  const [text, setText] = useState(String(start.own ? start.stake : (savedOwn ?? '')))
  const [settled, setSettled] = useState(true)
  useEffect(() => {
    if (settled) return
    const timer = setTimeout(() => setSettled(true), text ? TYPING_MS : 0)
    return () => clearTimeout(timer)
  }, [settled, text])

  const low = balance < MIN_STAKE
  const custom = own && !low
  const sum = Number(text)
  const problem: OwnProblem | null = !text
    ? null
    : !isWhole(text)
      ? 'whole'
      : sum < MIN_STAKE
        ? 'small'
        : sum > MAX_STAKE
          ? 'big'
          : sum > balance
            ? 'poor'
            : null
  const value = !custom ? affordable(ready, balance) : text && !problem ? sum : null
  return {
    balance,
    low,
    own: custom,
    text,
    value,
    /** Что показать под полем. Пока игрок печатает, ничего. */
    problem: custom && settled ? problem : null,
    pick: (stake: Stake) => {
      setOwn(false)
      setPicked(stake)
    },
    openOwn: () => {
      setOwn(true)
      setSettled(true)
    },
    type: (text: string) => {
      setText(text)
      setSettled(false)
    },
    leave: () => setSettled(true),
  }
}
export type StakeChoice = ReturnType<typeof useStake>
