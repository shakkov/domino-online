import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { parentPort, workerData } from 'node:worker_threads'
import { type Job, review } from './review.ts'

/** Сколько ядер дано серверу. На маленьком тарифе это доля одного ядра. */
function cores(): number {
  try {
    const [quota, period] = readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').split(' ')
    if (quota !== 'max') return Number(quota) / Number(period)
  } catch {
    // Не Linux или предел не задан.
  }
  return availableParallelism()
}

/** Доля процессора, которую можно занять: остальное нужно партиям. */
const SHARE = Math.min(1, cores() * 0.4)
const SLICE_MS = 4
const cell = new Int32Array(new SharedArrayBuffer(4))
const spent = () => {
  const { user, system } = process.threadCpuUsage()
  return (user + system) / 1_000
}
let mark = spent()
/** Поработал чуть-чуть, потом поспал, чтобы в среднем не занять больше своей доли. */
function pause() {
  const worked = spent() - mark
  if (SHARE >= 1 || worked < SLICE_MS) return
  Atomics.wait(cell, 0, 0, worked / SHARE - worked)
  mark = spent()
}

export type Message = { done: number; total: number } | { analysis: ReturnType<typeof review> }
const send = (message: Message) => parentPort?.postMessage(message)

const analysis = review(workerData as Job, (done, total) => send({ done, total }), pause)
send({ analysis })
