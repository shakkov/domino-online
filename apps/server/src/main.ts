import { buildApp } from './app.ts'
import { loadConfig } from './config.ts'
import { prepareDatabase } from './db/prepare.ts'

const config = loadConfig()
await prepareDatabase(config.MIGRATION_DATABASE_URL ?? config.DATABASE_URL, config.DATABASE_URL, {
  setPassword: config.DATABASE_APP_PASSWORD !== undefined,
})

const app = await buildApp(config)
await app.listen({ port: config.PORT, host: config.HOST })

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.close().then(
      () => process.exit(0),
      () => process.exit(1),
    )
  })
}
