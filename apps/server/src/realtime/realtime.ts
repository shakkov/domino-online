import type { Server as HttpServer } from 'node:http'
import {
  type Ack,
  type ClientEvents,
  type CommandData,
  type CommandName,
  type ServerEvents,
  socketCommands,
} from '@domino/contracts'
import { Server, type Socket } from 'socket.io'
import { AppError } from '../errors.ts'
import { Limiter } from '../limiter.ts'
import type { Log } from '../log.ts'

type SocketData = { userId: string; sessionId: string }
type GameSocket = Socket<ClientEvents, ServerEvents, Record<string, never>, SocketData>
export type Handlers = { [K in CommandName]: (userId: string, data: CommandData<K>) => Promise<void> | void }

const MAX_SOCKETS = 10
const userRoom = (id: string) => `user:${id}`
const sessionRoom = (id: string) => `session:${id}`

/** Подключения Socket.IO: проверка сессии, личные комнаты, кто в сети. */
export class Realtime {
  private io: Server<ClientEvents, ServerEvents, Record<string, never>, SocketData> | null = null
  private retired = false
  private readonly counts = new Map<string, number>()
  private readonly commands = new Limiter(20, 5_000)

  isOnline(userId: string): boolean {
    return (this.counts.get(userId) ?? 0) > 0
  }

  send<E extends keyof ServerEvents>(userId: string, event: E, ...data: Parameters<ServerEvents[E]>) {
    this.io?.to(userRoom(userId)).emit(event, ...data)
  }

  hasSockets(): boolean {
    return this.counts.size > 0
  }

  /** Партии ведёт уже другой сервер: отпускаем игроков к нему и новых не берём. */
  retire() {
    this.retired = true
    this.io?.disconnectSockets(true)
  }

  sessionIds(): string[] {
    return [...new Set([...(this.io?.sockets.sockets.values() ?? [])].map((s) => s.data.sessionId))]
  }

  endSession(sessionId: string) {
    this.io?.in(sessionRoom(sessionId)).disconnectSockets(true)
  }

  endUser(userId: string) {
    this.io?.in(userRoom(userId)).disconnectSockets(true)
  }

  attach(
    server: HttpServer,
    options: {
      origin: string
      log: Log
      authenticate: (cookie: string) => Promise<SocketData | null>
      handlers: Handlers
      onOnline: (userId: string, firstSocket: boolean) => void
      onOffline: (userId: string) => void
    },
  ) {
    const { origin, log, authenticate, handlers, onOnline, onOffline } = options
    this.io = new Server(server, {
      serveClient: false,
      transports: ['websocket'],
      maxHttpBufferSize: 16 * 1024,
      pingInterval: 10_000,
      pingTimeout: 8_000,
      allowRequest: (req, done) => {
        // На вебсокеты CORS не действует: без этой проверки чужой сайт подключился бы с куками игрока.
        done(null, req.headers.origin === origin)
      },
    })
    this.io.use(async (socket, next) => {
      try {
        const found = await authenticate(socket.request.headers.cookie ?? '')
        if (!found) return next(new Error('UNAUTHORIZED'))
        if (this.retired) return next(new Error('INTERNAL'))
        if ((this.counts.get(found.userId) ?? 0) >= MAX_SOCKETS) return next(new Error('RATE_LIMITED'))
        socket.data = found
        next()
      } catch (error) {
        log.error({ err: error }, 'socket auth failed')
        next(new Error('INTERNAL'))
      }
    })
    this.io.on('connection', (socket) => {
      const { userId, sessionId } = socket.data
      void socket.join([userRoom(userId), sessionRoom(sessionId)])
      const count = (this.counts.get(userId) ?? 0) + 1
      this.counts.set(userId, count)
      for (const name of Object.keys(socketCommands) as CommandName[]) {
        this.register(socket, name, handlers[name], log)
      }
      socket.on('disconnect', () => {
        const left = (this.counts.get(userId) ?? 1) - 1
        if (left > 0) this.counts.set(userId, left)
        else {
          this.counts.delete(userId)
          this.commands.forget(userId)
          onOffline(userId)
        }
      })
      onOnline(userId, count === 1)
    })
  }

  private register<K extends CommandName>(socket: GameSocket, name: K, handler: Handlers[K], log: Log) {
    const listener = async (raw: unknown, ack: unknown) => {
      const reply = (answer: Ack) => {
        if (typeof ack === 'function') ack(answer)
      }
      if (!this.commands.take(socket.data.userId)) return reply({ ok: false, code: 'RATE_LIMITED' })
      const parsed = socketCommands[name].safeParse(raw)
      if (!parsed.success) return reply({ ok: false, code: 'VALIDATION_FAILED' })
      try {
        await handler(socket.data.userId, parsed.data as CommandData<K>)
        reply({ ok: true })
      } catch (error) {
        if (error instanceof AppError) return reply({ ok: false, code: error.code })
        log.error({ err: error, command: name }, 'command failed')
        reply({ ok: false, code: 'INTERNAL' })
      }
    }
    // Тип события выводится из имени, но TypeScript не связывает его с обобщённым K.
    ;(socket as unknown as { on(event: string, fn: typeof listener): void }).on(name, listener)
  }

  async close() {
    await this.io?.close()
  }
}
