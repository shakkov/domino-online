// Рекламный кадр. Живёт на отдельном адресе и обменивается с игрой только словами из списка ниже.
// Из игры приходит: show. В игру уходит: ready, shown, empty, done.
const query = new URLSearchParams(location.search)
const game = query.get('game') ?? ''
const banner = query.get('format') === 'banner'
const say = (type) => parent.postMessage({ type }, game)

/** Своя заглушка: ничего не загружает и ничего не сохраняет. */
const stub = {
  prepare: async () => {},
  show() {
    const box = document.createElement('div')
    box.className = banner ? 'demo banner' : 'demo'
    const title = document.createElement('b')
    title.textContent = 'Здесь будет объявление'
    const note = document.createElement('span')
    note.textContent = banner ? 'Высота места не меняется' : 'Его показывает рекламная сеть'
    box.append(title, note)
    document.body.replaceChildren(box)
    say('shown')
  },
}

/** Google Ad Placement API в тестовом режиме: https://developers.google.com/ad-placement/docs/test */
const google = {
  prepare: () =>
    new Promise((resolve, reject) => {
      // Небольшого блока в тестовом режиме у Google нет, поэтому и загружать нечего.
      if (banner) return reject()
      const push = (options) => window.adsbygoogle.push(options)
      window.adsbygoogle = window.adsbygoogle ?? []
      // Без согласия объявления не подбираются под человека.
      window.adsbygoogle.requestNonPersonalizedAds = query.get('personal') === '1' ? 0 : 1
      const script = document.createElement('script')
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(query.get('client') ?? '')}`
      script.crossOrigin = 'anonymous'
      script.dataset.adbreakTest = 'on'
      script.dataset.adFrequencyHint = '30s'
      script.onerror = reject
      document.head.append(script)
      push({ preloadAdBreaks: 'on', sound: 'off', onReady: resolve })
    }),
  show() {
    let shown = false
    window.adsbygoogle.push({
      type: 'next',
      name: 'after-match',
      beforeAd() {
        shown = true
        say('shown')
      },
      adBreakDone: () => say(shown ? 'done' : 'empty'),
    })
  },
}

const network = query.get('net') === 'google-test' ? google : stub
if (parent !== window && URL.canParse(game)) {
  addEventListener('message', (e) => {
    if (e.source === parent && e.origin === game && e.data?.type === 'show') network.show()
  })
  network.prepare().then(
    () => say('ready'),
    () => say('empty'),
  )
}
