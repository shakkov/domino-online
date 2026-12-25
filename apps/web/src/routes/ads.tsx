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
  return (
    <Shell section="profile">
      <main className="main" style={{ maxWidth: 760 }}>
        <div className="col" style={{ gap: 8 }}>
          <BackLink to="/profile/settings">Настройки</BackLink>
          <h1>Реклама</h1>
        </div>
        {!plus ? (
          <Ghost when={!me}>
            {me && !ads && (
              <p>
                <span className="tag pls">Скоро</span> Сейчас реклама выключена и её код не загружается. Ваш
                выбор ниже запомним.
              </p>
            )}
            {ads?.frame ? <InFrame /> : <ByLink codes={!ads || !!ads.codes} />}
            <Link to="/privacy">Как мы храним ваши данные</Link>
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
          <p className="mute">С подпиской «Дубль+» рекламы в игре нет.</p>
        )}
      </main>
    </Shell>
  )
}

/** Объявления в кадре после партии и в лобби. */
function InFrame() {
  const { adConsent, set } = useSettings()
  return (
    <>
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
          Тип устройства, примерную страну и показанные объявления. Ник, баланс и историю партий мы ей не
          передаём.
        </p>
      </section>
    </>
  )
}

/** Ссылка на экране итога и код сети в лобби. */
function ByLink({ codes }: { codes: boolean }) {
  const { adCode, set } = useSettings()
  return (
    <>
      {codes && (
        <section className="col" style={{ gap: 4 }}>
          <Switch
            title="Реклама в лобби"
            note="Код сети может сохранять cookies, открывать рекламу в новой вкладке, видит, что на экране, и может действовать в лобби за вас. В партии, кошельке и настройках его нет"
            checked={adCode === true}
            onChange={(on) => set({ adCode: on })}
          />
        </section>
      )}
      <section className="col">
        <h2>Кнопка после партии</h2>
        <ul className="dots">
          <li>Одна кнопка внизу экрана результата, с пометкой «Реклама».</li>
          <li>Сайт рекламодателя открывается в новой вкладке, только если вы нажмёте сами.</li>
        </ul>
      </section>
      <section className="col">
        <h2>Что узнаёт сеть от кнопки</h2>
        <p>
          Пока вы не нажали, ничего. После нажатия то же, что любой сайт, который вы открываете: тип
          устройства и примерную страну. Он может попросить сохранить cookies. Ник, баланс и историю партий мы
          не передаём.
        </p>
      </section>
    </>
  )
}
