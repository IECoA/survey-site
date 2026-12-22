/**
 * Survey configuration.
 * To reuse this app for Stage 2.3 or another round:
 * 1. Replace PNGs in ./variants/
 * 2. Update surveyId, variants, orders, and copy below
 * 3. Point appsScriptUrl to your new (or same) Google Apps Script Web App URL
 */
export const SURVEY_CONFIG = {
  // Identifier stored with every response row (change to e.g. 'stage-2.3-finalists' next round)
  surveyId: 'stage-2.2-screening',

  // Paste your deployed Google Apps Script Web App URL here (ends with /exec).
  // While empty, the app runs in local preview/dry-run mode and logs payloads to console.
  appsScriptUrl: 'https://script.google.com/macros/s/AKfycbyrm5k0x7uT9wQ0kNie_PURHsJH4hbX2J83nsEJgfjFIUirycxEcCMyZyQIdvKgZEq1/exec',

  // Duration of the Q2 first-impression reveal in seconds
  firstImpressionSeconds: 6,

  // Desktop breakpoint (px): viewports wider than this show the QR code screen first
  desktopMinWidth: 560,

  // Variant definitions: real Figma IDs (logged privately to Google Sheets)
  // Respondents only see sequential numbers 1..N in their assigned display order.
  variants: [
    { id: '01', src: './variants/01.png' },
    { id: '02', src: './variants/02.png' },
    { id: '03', src: './variants/03.png' },
    { id: '04', src: './variants/04.png' },
    { id: '05', src: './variants/05.png' },
    { id: '06', src: './variants/06.png' },
    { id: '07', src: './variants/07.png' },
  ],

  // 14-row Williams balanced Latin-square design for 7 variants:
  // - Rows 0..6: each variant 01..07 appears first (Q2) exactly once.
  // - Rows 7..13: reversed Williams sequences so across 14 respondents every variant
  //   appears first twice and every ordered neighbor transition (A -> B) is balanced.
  latinSquareOrders: [
    ['01', '02', '07', '03', '06', '04', '05'],
    ['04', '05', '03', '06', '02', '07', '01'],
    ['07', '01', '06', '02', '05', '03', '04'],
    ['03', '04', '02', '05', '01', '06', '07'],
    ['06', '07', '05', '01', '04', '02', '03'],
    ['02', '03', '01', '04', '07', '05', '06'],
    ['05', '06', '04', '07', '03', '01', '02'],
    ['05', '04', '06', '03', '07', '02', '01'],
    ['01', '07', '02', '06', '03', '05', '04'],
    ['04', '03', '05', '02', '06', '01', '07'],
    ['07', '06', '01', '05', '02', '04', '03'],
    ['03', '02', '04', '01', '05', '07', '06'],
    ['06', '05', '07', '04', '01', '03', '02'],
    ['02', '01', '03', '07', '04', '06', '05'],
  ],

  cohorts: [
    {
      id: 'design_creative',
      label: 'Дизайн / креатив',
    },
    {
      id: 'other_uses_planners',
      label: 'Другой отдел (пользуюсь бумажными ежедневниками/блокнотами)',
    },
    {
      id: 'other_rarely',
      label: 'Другой отдел (редко пользуюсь)',
    },
  ],

  // Balanced positive/critical first-impression chips for Q2 (shuffled per session)
  q2EmotionChips: [
    'Уютный / тёплый',
    'Обычный / как у всех',
    'Современный',
    'Строгий / официальный',
    'Дорогой / качественный',
    'Скучный / сухой',
    'Стильный / запоминающийся',
    'Тяжёлый / перегруженный',
  ],

  copy: {
    pageTitle: 'Выбор визуального стиля',
    desktop: {
      badge: 'Лучше с телефона',
      title: 'Откройте опрос на телефоне',
      body: 'Мы показываем экраны в реальном мобильном масштабе. Наведите камеру телефона на QR-код, чтобы пройти опрос — это займёт 3 минуты.',
      copyButton: 'Скопировать ссылку',
      copiedButton: 'Ссылка скопирована',
      fallbackLink: 'Нет телефона под рукой? Продолжить с компьютера',
    },
    intro: {
      lead: 'Опрос по направлению визуального стиля. Посмотрите 7 экранов с телефона — это займёт 3 минуты, правильных ответов нет. Ответы анонимизированы.',
      q1Title: '1. Ваша роль в компании',
      startButton: 'Начать',
      loadingButton: 'Загружаем экран…',
    },
    q2Ready: {
      stepLabel: 'Шаг 2 из 5',
      title: 'Первый взгляд (6 секунд)',
      body: 'Сейчас на 6 секунд появится один экран магазина. Просто посмотрите на него в обычном темпе — страницу можно пролистать. Затем экран скроется, и мы зададим короткий вопрос.',
      showButton: 'Показать экран',
    },
    q2Reveal: {
      skipButton: 'Ответить',
      secondsSuffix: 'сек',
    },
    q2Ask: {
      stepLabel: 'Шаг 2 из 5',
      title: 'Какое первое впечатление производит этот магазин?',
      hint: 'Выберите 1–2 подходящих слова (и при желании допишите своё).',
      placeholder: 'Свой вариант (необязательно)…',
      limitNotice: 'Уже выбрано 2 варианта — сначала снимите один из них.',
      nextButton: 'Перейти к 7 экранам',
    },
    browse: {
      stepLabel: 'Шаг 3 из 5',
      title: 'Посмотрите все 7 экранов',
      hint: 'Переключайтесь между экранами сверху и листайте вниз, как обычный сайт.',
      viewedPrefix: 'Просмотрено',
      viewedOf: 'из',
      prevButton: 'Предыдущий',
      nextScreenButton: 'Дальше',
      proceedButton: 'Перейти к выбору',
      remainingPrefix: 'осталось',
    },
    q3: {
      stepLabel: 'Шаг 4 из 5 · Топ-2',
      title: 'Выберите 2 варианта, в которые больше всего хочется кликнуть и рассматривать обложки',
      hint: 'Нажмите на карточку, чтобы выбрать. Кнопка «Открыть» показывает экран целиком.',
      zoomLabel: 'Открыть',
      counterPrefix: 'Выбрано',
      counterOf: 'из 2',
      limitNotice: 'Уже выбрано 2 варианта — сначала снимите один из них.',
      backButton: 'Экраны',
      nextButton: 'Далее',
    },
    q4: {
      stepLabel: 'Шаг 4 из 5 · Слабый',
      title: 'Выберите 1 вариант, который кажется самым слабым, неудобным или наименее убедительным',
      hint: 'Варианты из вашего топ-2 отключены, но их всё ещё можно открыть для сравнения.',
      topBadge: 'Ваш топ',
      backButton: 'Назад',
      nextButton: 'Далее',
    },
    q5: {
      stepLabel: 'Шаг 5 из 5',
      similarTitle: 'Какие 2 варианта показались вам слишком похожими друг на друга?',
      optionalBadge: 'необязательно',
      similarHint: 'Выберите пару (ровно 2) или оставьте пустым, если все показались разными.',
      similarHalfWarning: 'Выберите второй похожий вариант или снимите выделение, чтобы пропустить.',
      limitNotice: 'Уже выбрано 2 варианта — сначала снимите один из них.',
      commentTitle: 'В 1–2 фразах — что зацепило в лучшем и что оттолкнуло в слабом?',
      commentPlaceholder: 'Коротко, своими словами…',
      summaryTopLabel: 'Ваш топ-2',
      summaryWeakLabel: 'Самый слабый',
      backButton: 'Назад',
      submitButton: 'Отправить ответы',
      submittingButton: 'Отправляем…',
      submitError: 'Не удалось отправить ответы. Проверьте интернет и попробуйте ещё раз.',
    },
    modal: {
      titlePrefix: 'Вариант',
      closeLabel: 'Закрыть',
      selectTop: 'Выбрать в топ-2',
      unselectTop: 'Убрать из топ-2',
      selectWeak: 'Выбрать как слабый',
      unselectWeak: 'Убрать выбор',
      selectSimilar: 'Отметить как похожий',
      unselectSimilar: 'Снять отметку',
    },
    thanks: {
      title: 'Спасибо! Ответы записаны',
      body: 'Ваше мнение поможет выбрать визуальное направление. Вкладку можно закрыть.',
      alreadySubmittedTitle: 'Вы уже прошли этот опрос',
      alreadySubmittedBody: 'Спасибо за участие! Ваши ответы уже сохранены.',
      demoNotice: 'Режим локального предпросмотра: appsScriptUrl в config.js не задан, ответ выведен в консоль браузера.',
    },
  },
};
