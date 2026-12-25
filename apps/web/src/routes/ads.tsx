import { AD_FREE_MATCHES } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { queries } from '../lib/api.ts'
import { useSettings } from '../lib/settings.ts'
import { Ghost } from '../ui/Ghost.tsx'
import { Shell } from '../ui/Shell.tsx'
import { BackLink, Switch } from '../ui/ui.tsx'

/** Когда бывает реклама и можно ли подбирать её под игрока. */
export function AdSettings() {
  const me = useQuery(queries.me).data
  const [ads, plus] = [me?.ads, me?.plus.active]
  const { adConsent, set } = useSettings()
  return (
    <Shell section="profile">
      <main className="main" style={{ maxWidth: 760 }}>
        <div className="col" style={{ gap: 8 }}>
          <BackLink to="/profile/settings">Настройки</BackLink>
          <h1>Реклама</h1>
        </div>
        {ads || !me ? (
          <Ghost when={!me}>
            <section className="col" style={{ gap: 4 }}>
              <Switch
                title="Подбирать рекламу под меня"
                note="Разрешает рекламной сети хранить cookies на этом устройстве"
                checked={adConsent === 'personal'}
                onChange={(on) => set({ adConsent: on ? 'personal' : 'basic' })}
              />
            </section>
            <section className="col">
              <h2>Когда она появляется</h2>
              <ul className="dots">
                <li>После каждой партии, когда вы уходите с экрана результата.</li>
                <li>Перед реваншем, пока соперник смотрит свою.</li>
                <li>Небольшой блок внизу лобби.</li>
                <li>Первые {AD_FREE_MATCHES} партии идут без рекламы.</li>
                <li>Во время партии и поиска её не бывает.</li>
              </ul>
            </section>
            <section className="col">
              <h2>Что узнаёт рекламная сеть</h2>
              <p>
                Тип устройства, примерную страну и показанные объявления. Ник, баланс и историю партий мы ей
                не передаём.
              </p>
            </section>
            <section className="panel row sp wrap">
              <span>
                <b>Убрать рекламу совсем</b>
                <br />
                <span className="mute">Входит в подписку «Дубль+»</span>
              </span>
              <Link className="b" to="/plus">
                Посмотреть
              </Link>
            </section>
          </Ghost>
        ) : (
          <p className="mute">
            {plus ? 'С подпиской «Дубль+» рекламы в игре нет.' : 'Сейчас рекламы в игре нет.'}
          </p>
        )}
      </main>
    </Shell>
  )
}
