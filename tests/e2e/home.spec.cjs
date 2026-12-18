const { test, expect } = require('@playwright/test');

const U = { j: 'U_JEROME', a: 'U_ANTHONY', w: 'U_WILL' };
const E = { c: 'EVT_COMMUNAY', g: 'EVT_GENAS', ch: 'EVT_CHARLY', t: 'EVT_TOUR', col: 'EVT_COLOMBIER', shared: 'EVT_SHARED' };
const D = { c: 'J_COMMUNAY', g: 'J_GENAS_J1', g2: 'J_GENAS_J2', ch: 'J_CHARLY', t1: 'J_TOUR_1', t2: 'J_TOUR_2', col1: 'J_COLOMBIER_J1', col2: 'J_COLOMBIER_J2', s1: 'J_SHARED_1', s2: 'J_SHARED_2', noStock: 'J_NO_STOCK', unprepared: 'J_UNPREPARED' };
const auth = (...ids) => JSON.stringify(ids.map(user_id => ({ user_id })));

const events = [
  { mission_id: E.c, nom: 'Marché de Noël de Communay', date_debut: '2026-11-28', date_fin: '2026-11-28', ville: 'Communay', lieu: 'Place de la Mairie', adresse: 'Place de la Mairie, 69360 Communay', horaires: 'Samedi 11h - 19h', mise_en_place: 'Samedi 9h - 10h30' },
  { mission_id: E.g, nom: 'Marché de Noël de Genas', date_debut: '2026-12-05', date_fin: '2026-12-06', ville: 'Genas', lieu: 'Place Ronshausen', horaires: 'Samedi 10h - 18h Dimanche 10h - 17h', mise_en_place: 'Samedi 8h - 9h Dimanche 8h30 - 9h30' },
  { mission_id: E.ch, nom: 'Marché de Noël de Charly', date_debut: '2026-11-28', date_fin: '2026-11-28', ville: 'Charly' },
  { mission_id: E.t, nom: 'Marché de Noël de La Tour de Salvagny', date_debut: '2026-12-05', date_fin: '2026-12-06', lieu: 'La Tour de Salvagny' },
  { mission_id: E.col, nom: 'Marché de Noël de Colombier-Saugnieu', date_debut: '2026-11-28', date_fin: '2026-11-29', ville: 'Colombier-Saugnieu', lieu: 'Salle Dauphinoise', adresse: '2 route de Pont de Chéruy, 69124 Colombier-Saugnieu', horaires: 'Samedi 11h - 19h Dimanche 10h - 18h', mise_en_place: 'Samedi 9h - 10h30' },
  { mission_id: E.shared, nom: 'Marché partagé', date_debut: '2026-12-12', date_fin: '2026-12-19' }
];
const day = (id, event, date, sellers, stock = '', jour = 'J1', statut = 'prevu', extra = {}) => ({ journee_id: id, mission_id: event, stock_mission_id: stock, date, jour_label: jour, statut, vendeurs_autorises: auth(...sellers), ...extra });
const days = [
  day(D.c, E.c, '2026-11-28', [U.j]),
  day(D.g, E.g, '2026-12-05', [U.j], 'MST_SHARED', 'J1'),
  day(D.g2, E.g, '2026-12-06', [U.j], 'MST_SHARED', 'J2'),
  day(D.ch, E.ch, '2026-11-28', [U.a]),
  day(D.t1, E.t, '2026-12-05', [U.a, U.w], '', 'J1'),
  day(D.t2, E.t, '2026-12-06', [U.a, U.w], '', 'J2'),
  day(D.col1, E.col, '2026-11-28', [U.w], 'MST_COLOMBIER', 'J1', 'prevu', { note: 'Ouverture au public : Samedi 11h - 19h Mise en place : Samedi 9h - 10h30' }),
  day(D.col2, E.col, '2026-11-29', [U.w], 'MST_COLOMBIER', 'J2', 'prevu', { note: 'Ouverture au public : Dimanche 10h - 18h' }),
  day(D.s1, E.shared, '2026-12-12', [U.j], 'MST_SHARED', 'J1', 'cloture'),
  day(D.s2, E.shared, '2026-12-13', [U.j], 'MST_SHARED', 'J2'),
  day(D.noStock, E.shared, '2026-12-20', [U.j]),
  day(D.unprepared, E.shared, '2026-12-21', [U.j], 'MST_UNPREPARED')
];
const users = [
  { user_id: U.j, nom: 'Jérôme', role: 'admin', actif: true },
  { user_id: U.a, nom: 'Anthony', role: 'vendeur', actif: true },
  { user_id: U.w, nom: 'William', role: 'vendeur', actif: true }
];

async function installFixture(page, { selected = D.ch, offline = false, delayed = false, legacy = false, goalUnavailable = false, today = '2026-11-26' } = {}) {
  await page.addInitScript(({ userId, staleDay, users, events, days, ids, delayed, legacy, goalUnavailable, today }) => {
    const NativeDate = globalThis.Date;
    let fixedNow = NativeDate.parse(`${localStorage.getItem('__lugdurum_e2e_today') || today}T11:00:00.000Z`);
    globalThis.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [fixedNow])); }
      static now() { return fixedNow; }
    };
    if (localStorage.getItem('lugdurum_current_user_id') === null) {
      localStorage.setItem('lugdurum_current_user_id', userId);
    }
    const selectedDayKey = 'lugdurum_home_selected_journee:' + userId;
    if (localStorage.getItem(selectedDayKey) === null) {
      localStorage.setItem(selectedDayKey, staleDay);
      localStorage.setItem(selectedDayKey + ':explicit', 'true');
    }
    localStorage.setItem('lugdurum_users_list_cache', JSON.stringify(users));
    const fixtureState = {
      events: structuredClone(events), days: structuredClone(days), users: structuredClone(users),
      stockMissions: [
        { mission_id: 'MST_SHARED', nom: 'Stock partagé', statut: 'preparee', stock_prepare: true },
        { mission_id: 'MST_COLOMBIER', nom: 'Stock Colombier', statut: 'preparee', stock_prepare: true },
        { mission_id: 'MST_UNPREPARED', nom: 'Stock à préparer', statut: 'a_preparer', stock_prepare: false }
      ],
      calls: [], coreDataCalls: 0, collectiveGoalAmount: 0, collectiveGoalContributions: { U_ANTHONY: 463.86, U_JEROME: 125.96, U_WILL: 999.72 }, collectiveGoalDailyContributions: { U_ANTHONY: 46.12, U_JEROME: 0, U_WILL: 91.5 }, collectiveGoalLegacyResponse: false, collectiveGoalUnavailable: goalUnavailable, collectiveGoalCalls: 0, collectiveGoalRequestsInFlight: 0, sellerDetailsCalls: [], sellerDetailsOverrides: {}, sellerDetailsFail: ""
    };
    globalThis.__LUGDURUM_FIXTURE_STATE__ = fixtureState;
    globalThis.__LUGDURUM_FIXTURE_CONTROL__ = {
      setToday(value) {
        fixedNow = NativeDate.parse(`${value}T11:00:00.000Z`);
        localStorage.setItem('__lugdurum_e2e_today', value);
      },
      setDayStatus(id, status) {
        const target = fixtureState.days.find(item => item.journee_id === id);
        if (target) target.statut = status;
      },
      setDaySellers(id, sellerIds) {
        const target = fixtureState.days.find(item => item.journee_id === id);
        if (target) target.vendeurs_autorises = JSON.stringify(sellerIds.map(user_id => ({ user_id })));
      }
    };
    const fixtureApi = {
      setCurrentUserId() {},
      getHomeData(params = {}) {
        fixtureState.calls.push(structuredClone(params));
        const activeUser = params.user_id || params.current_user_id || userId;
        const todayIso = params.today || new NativeDate(fixedNow).toISOString().slice(0, 10);
        const authorized = fixtureState.days
          .filter(d => JSON.parse(d.vendeurs_autorises).some(v => v.user_id === activeUser))
          .filter(d => !/clotur|annul/i.test(d.statut || ''))
          .sort((a, b) => a.date.localeCompare(b.date) || a.journee_id.localeCompare(b.journee_id));
        const today = authorized.filter(d => d.date === todayIso);
        const selected = authorized.find(d => d.journee_id === params.selected_day_id);
        const day = today.length
          ? (today.find(d => d.journee_id === params.selected_day_id) || (today.length === 1 ? today[0] : null))
          : (selected || authorized.find(d => d.date > todayIso) || null);
        const event = fixtureState.events.find(e => e.mission_id === day?.mission_id) || null;
        const stock = fixtureState.stockMissions.find(m => m.mission_id === day?.stock_mission_id) || null;
        const context = { user_id: activeUser, journee_id: day?.journee_id || '', mission_id: day?.mission_id || '', stock_mission_id: day?.stock_mission_id || '' };
        const revenue = day?.journee_id === ids.c ? 125 : day?.journee_id === ids.g ? 450 : day?.journee_id === ids.g2 ? 350 : day?.journee_id?.includes('TOUR') ? 650 : 777;
        const payload = { tables: { inscriptions: [], events: fixtureState.events, stockMissions: fixtureState.stockMissions, journees: fixtureState.days, transactions: [], mouvementsStock: [] }, active: { journee: day, mission: stock, work_context: context, resume: { ca_jour_ttc: revenue, nb_transactions: day?.journee_id === ids.c ? 2 : 7, ca_evenement_ttc: revenue } } };
        if (legacy) {
          return Promise.resolve({
            tables: payload.tables,
            active: { journee: fixtureState.days.find(item => item.journee_id === ids.t1) || null },
            upcomingItems: fixtureState.events,
            selected: { type: 'mission', id: ids.t }
          });
        }
        const respond = () => payload;
        return delayed && params.selected_day_id === ids.g
          ? new Promise(resolve => setTimeout(() => resolve(respond()), 1200))
          : Promise.resolve(respond());
      },
      getCollectiveGoal() {
        fixtureState.collectiveGoalCalls += 1;
        fixtureState.collectiveGoalRequestsInFlight += 1;
        return Promise.resolve().then(() => {
          if (fixtureState.collectiveGoalUnavailable) throw new Error('Serveur collectif indisponible');
          if (fixtureState.collectiveGoalLegacyResponse) return {
            available: true,
            goal_id: 'noel-2026',
            target: 14000,
            amount: fixtureState.collectiveGoalAmount,
            contributions: fixtureState.collectiveGoalContributions,
            daily_contributions: fixtureState.collectiveGoalDailyContributions,
            daily_date: new NativeDate(fixedNow).toISOString().slice(0, 10),
            eligible_day_count: 21,
            updated_at: new NativeDate(fixedNow).toISOString()
          };
          return {
          available: true,
          goal_id: 'noel-2026',
          targets: [15000, 17500, 20000],
          amount: fixtureState.collectiveGoalAmount,
          contributions: fixtureState.collectiveGoalContributions,
          daily_contributions: fixtureState.collectiveGoalDailyContributions,
          daily_date: new NativeDate(fixedNow).toISOString().slice(0, 10),
          eligible_day_count: 21,
          updated_at: new NativeDate(fixedNow).toISOString()
          };
        }).finally(() => { fixtureState.collectiveGoalRequestsInFlight -= 1; });
      },
      getCollectiveGoalSellerDetails({ seller_id }) {
        fixtureState.sellerDetailsCalls.push(seller_id);
        if (fixtureState.sellerDetailsFail === seller_id) return Promise.reject(new Error("Fixture indisponible"));
        if (fixtureState.sellerDetailsOverrides[seller_id]) return Promise.resolve({ available:true, seller_id, goal_id:"noel-2026", periods:{ total:fixtureState.sellerDetailsOverrides[seller_id] } });
        return Promise.resolve({ available:true, seller_id, daily_date:'2026-11-28', periods:{
          total:{revenue:463.86,card:300,cash:150,other:13.86,bottles:{'50':2,'20':3},products:[{format_cl:50,code:'VB',name:'Vanille Bleue',quantity:2},{format_cl:20,code:'AT',name:'Abricot Tonka',quantity:3}]},
          daily:{revenue:46.12,card:40,cash:6.12,other:0,bottles:{'50':1,'20':0},products:[{format_cl:50,code:'VB',name:'Vanille Bleue',quantity:1}]}
        }});
      },
      getCoreData() {
        fixtureState.coreDataCalls += 1;
        return { inscriptions: [], missions: fixtureState.events, missionsStock: fixtureState.stockMissions, journees: fixtureState.days, transactions: [], mouvementsStock: [] };
      },
      getVenteRapideData() {
        return { catalogue: [], offresVente: [], tables: { catalogue: [], offresVente: [] } };
      }
    };
    globalThis.__LUGDURUM_HOME_FIXTURE__ = fixtureApi.getHomeData;
    globalThis.__LUGDURUM_HOME_FIXTURE_CORE__ = fixtureApi.getCoreData;
    globalThis.__LUGDURUM_FIXTURE_VENTE_RAPIDE__ = fixtureApi.getVenteRapideData;
    globalThis.__LUGDURUM_FIXTURE_COLLECTIVE_GOAL__ = fixtureApi.getCollectiveGoal;
    globalThis.__LUGDURUM_FIXTURE_SELLER_DETAILS__ = fixtureApi.getCollectiveGoalSellerDetails;
  }, { userId: U.j, staleDay: selected, users, events, days, ids: D, delayed, legacy, goalUnavailable, today });
  page.__fixtureExternalRequests = [];
  page.__fixtureExternalResponses = [];
  page.on('response', response => {
    if (new URL(response.url()).origin !== 'http://127.0.0.1:4173') {
      page.__fixtureExternalResponses.push(response.url());
    }
  });
  page.on('request', request => {
    const requestUrl = new URL(request.url());
    if (requestUrl.origin !== 'http://127.0.0.1:4173') {
      page.__fixtureExternalRequests.push(request.url());
      const safeParams = {};
      for (const key of ['action', 'goal_id', 'view', 'mode']) {
        if (requestUrl.searchParams.has(key)) safeParams[key] = requestUrl.searchParams.get(key);
      }
      const details = {
        method: request.method(),
        action: safeParams.action || '(absent)',
        params: safeParams,
        at: new Date().toISOString(),
        context: request.frame()?.url() || page.url()
      };
      page.evaluate(() => ({
        online: navigator.onLine,
        pendingWrites: (() => {
          try { return JSON.parse(localStorage.getItem('lugdurum_pending_writes') || '[]').length; }
          catch { return 'unreadable'; }
        })()
      })).then(state => console.log('[E2E external API request]', JSON.stringify({ ...details, ...state })))
        .catch(() => console.log('[E2E external API request]', JSON.stringify({ ...details, online: 'page-unavailable' })));
    }
  });
  await page.route('**/*', async route => {
    if (new URL(route.request().url()).origin !== 'http://127.0.0.1:4173') {
      page.__fixtureExternalRequests.push(route.request().url());
      await route.abort();
    }
    else await route.fallback();
  });
  await page.route(url => url.origin === 'http://127.0.0.1:4173' &&
    url.pathname.startsWith('/docs/') && url.pathname.endsWith('.html'), async route => {
    const response = await route.fetch();
    const source = await response.text();
    const apiTag = /<script src="\.\/lugdurum-api\.js\?v=\d+" defer><\/script>/;
    if (!apiTag.test(source)) {
      await route.fulfill({ response, body: source });
      return;
    }
    await route.fulfill({
      response,
      body: source.replace(apiTag, tag => `${tag}\n    <script src="../tests/e2e/api-bootstrap.js" defer></script>`)
    });
  });
  if (offline) await page.context().setOffline(true);
}

test.beforeEach(async ({ page }, testInfo) => installFixture(page, {
  delayed: testInfo.title.includes('réseau retardée') || testInfo.title.includes('réponse retardée'),
  legacy: testInfo.title.includes('ancien Apps Script'),
  goalUnavailable: testInfo.title.includes('aucun total connu'),
  today: /progression collective|modale vendeur/.test(testInfo.title) ? '2026-11-28' :
    testInfo.title.includes('régression accueil : contexte vendeur en ligne') ? '2026-12-06' : '2026-11-26'
}));

test.afterEach(async ({ page }) => {
  const pages = new Set([page, ...page.context().pages()]);
  const externalResponses = [...pages].flatMap(currentPage => currentPage.__fixtureExternalResponses || []);
  expect(externalResponses, 'aucune réponse API ou service externe ne doit sortir du mock').toEqual([]);
});

async function expectActionContext(page, locator, { user, day, event, stock = '' }) {
  const href = await locator.getAttribute('href');
  expect(href, 'l’action doit rester un lien réellement activé').toBeTruthy();
  const url = new URL(href, page.url());
  expect(url.searchParams.get('user_id')).toBe(user);
  expect(url.searchParams.get('journee_id')).toBe(day);
  expect(url.searchParams.get('mission_id')).toBe(event);
  expect(url.searchParams.get('event_id')).toBe(event);
  expect(url.searchParams.get('stock_mission_id') || '').toBe(stock);
}

test('Jérôme voit Communay, Genas comme autre journée, et aucun marché d’un autre vendeur', async ({ page }) => {
  await page.goto('./index.html');
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  const selector = page.locator('#homeDaySelect');
  const optionTexts = await selector.locator('option').allTextContents();
  expect(optionTexts.join(' ')).toContain('Genas');
  expect(optionTexts.join(' ')).not.toContain('Charly');
  expect(optionTexts.join(' ')).not.toContain('Salvagny');
  await expect(page.locator('.homeWorkflow')).not.toContainText('16 événements');
  await expect(page.locator('#watchList')).not.toContainText('Charly');
  await expect(page.locator('#watchList')).not.toContainText('Salvagny');
  await expect(page.locator('body')).not.toContainText('Marché de Noël de Charly');
  await expect(page.locator('body')).not.toContainText('La Tour de Salvagny');
  await expect(page.locator('#todayRevenue')).toContainText('125');
  await expect(page.locator('#homeEventRevenueTotal')).toContainText('125');
  const homeCall = await page.evaluate(() => window.__LUGDURUM_FIXTURE_STATE__.calls[0]);
  expect(homeCall.user_id).toBe(U.j);
  expect(homeCall.selected_day_id).toBe(D.ch);
  expect(homeCall.work_context).toBe(true);
  expect(homeCall.ignore_legacy_context).toBe(true);
  await expectActionContext(page, page.locator('#primaryAction'), { user: U.j, day: D.c, event: E.c });
  await expect(page.locator('.lugdurumDataStateBadgeText')).toHaveText('Données en ligne');
  await page.screenshot({ path: test.info().outputPath(`accueil-${test.info().project.name}.png`), fullPage: true });
});

test('la tuile regroupe le sélecteur, l’adresse Waze et les horaires exacts de la journée', async ({ page }) => {
  await page.goto('./index.html');
  await expect(page.locator('#homeDaySelect')).toBeVisible();
  await expect(page.locator('#statusHero #homeDaySelect')).toBeVisible();
  await expect(page.locator('#eventSelectorTitle')).toHaveText('Changer de journée');
  await expect(page.locator('body')).not.toContainText('Changer de journée actualise le parcours');
  await expect(page.locator('#homeDayDate')).toContainText('samedi 28 novembre 2026 · J1');
  await expect(page.locator('#homeSetupHours')).toHaveText('9h - 10h30');
  await expect(page.locator('#homePublicHours')).toHaveText('11h - 19h');
  const route = new URL(await page.locator('#homeAddressLink').getAttribute('href'));
  expect(route.hostname).toBe('waze.com');
  await expect(page.locator('#homeAddressText')).toHaveText('Place de la Mairie, 69360 Communay');
  expect(route.searchParams.get('q')).toBe('Place de la Mairie, 69360 Communay');
  await page.screenshot({ path: test.info().outputPath(`accueil-pratique-${test.info().project.name}.png`), fullPage: true });

  await page.locator('#homeDaySelect').selectOption(D.g2);
  await expect(page.locator('#homeDayDate')).toContainText('dimanche 06 décembre 2026 · J2');
  await expect(page.locator('#homeSetupHours')).toHaveText('8h30 - 9h30');
  await expect(page.locator('#homePublicHours')).toHaveText('10h - 17h');
  await expect(page.locator('#homePublicHours')).not.toContainText('samedi');
  await page.locator('#homeDaySelect').selectOption(D.g);
  await expect(page.locator('#homeDayDate')).toContainText('samedi 05 décembre 2026 · J1');
  expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(1);
});

test('les adresses et liens Waze suppriment les doublons sans perdre les compléments utiles', async ({ page }) => {
  await page.goto('./index.html');
  await expect(page.locator('#homeDaySelect')).toBeVisible();
  const cases = [
    [
      {
        "adresse": "Square du souvenir - Mairie Arnas, 69400 Arnas",
        "ville": "Arnas",
        "lieu": "Square du souvenir - Mairie Arnas"
      },
      [
        "Square du souvenir - Mairie Arnas, 69400 Arnas"
      ]
    ],
    [
      {
        "adresse": "Place de la Mairie, 69360 Communay",
        "ville": "Communay",
        "lieu": "place de la mairie"
      },
      [
        "Place de la Mairie, 69360 Communay"
      ]
    ],
    [
      {
        "adresse": "2 route de Pont de Chéruy, 69124 Colombier-Saugnieu",
        "ville": "Colombier-Saugnieu",
        "lieu": "Salle Dauphinoise"
      },
      [
        "2 route de Pont de Chéruy, 69124 Colombier-Saugnieu",
        "Salle Dauphinoise"
      ]
    ],
    [
      {
        "adresse": "12 rue de Paris",
        "ville": "Lyon",
        "lieu": "Salle des fêtes"
      },
      [
        "12 rue de Paris",
        "Lyon",
        "Salle des fêtes"
      ]
    ],
    [
      {
        "adresse": "1 rue de Varnasse",
        "ville": "Arnas"
      },
      [
        "1 rue de Varnasse",
        "Arnas"
      ]
    ],
    [
      {
        "ville": "Genas",
        "lieu": "Place Ronshausen"
      },
      [
        "Genas",
        "Place Ronshausen"
      ]
    ],
    [
      {
        "ville": "Genas",
        "lieu": "Mairie de Genas"
      },
      [
        "Mairie de Genas"
      ]
    ],
    [
      {
        "ville": "",
        "adresse": " ",
        "lieu": null
      },
      []
    ],
    [
      {
        "adresse": "2 rue de l'Église, 69000 Lyon",
        "lieu": "Rue de l’Eglise",
        "ville": "LYON"
      },
      [
        "2 rue de l'Église, 69000 Lyon"
      ]
    ]
  ];
  const results = await page.evaluate(cases => cases.map(([item]) => ({
    parts: window.LugdurumAPI.buildAddressParts(item),
    query: window.LugdurumAPI.buildWazeUrl(item) ? new URL(window.LugdurumAPI.buildWazeUrl(item)).searchParams.get('q') : ''
  })), cases);
  expect(results).toEqual(cases.map(([, parts]) => ({ parts, query: parts.join(' ') })));
});

test('William voit Colombier J1 et J2 sans reporter les horaires absents', async ({ page }) => {
  await page.goto('./index.html');
  await page.locator('.userPill').click({ force: true });
  await page.getByRole('button', { name: /William/ }).click({ force: true });
  await expect(page.locator('#missionTitle')).toContainText('Colombier-Saugnieu');
  await expect(page.locator('#homeDayDate')).toContainText('samedi 28 novembre 2026 · J1');
  await expect(page.locator('#homeSetupHours')).toHaveText('9h - 10h30');
  await expect(page.locator('#homePublicHours')).toHaveText('11h - 19h');
  const wazeQuery = new URL(await page.locator('#homeAddressLink').getAttribute('href')).searchParams.get('q');
  expect(decodeURIComponent(wazeQuery)).toContain('2 route de Pont de Chéruy');
  expect(decodeURIComponent(wazeQuery)).toContain('Colombier-Saugnieu');
  await expect(page.locator('#homeAddressText')).toHaveText('2 route de Pont de Chéruy, 69124 Colombier-Saugnieu · Salle Dauphinoise');

  await page.locator('#homeDaySelect').selectOption(D.col2);
  await expect(page.locator('#homeDayDate')).toContainText('dimanche 29 novembre 2026 · J2');
  await expect(page.locator('#homeSetupHours')).toHaveText('Non renseigné');
  await expect(page.locator('#homePublicHours')).toHaveText('10h - 18h');
});

test('Anthony conserve Charly comme contexte et une adresse absente reste explicite', async ({ page }) => {
  await page.goto('./index.html');
  await page.locator('.userPill').click({ force: true });
  await page.getByRole('button', { name: /Anthony/ }).click({ force: true });
  await expect(page.locator('#missionTitle')).toContainText('Charly');
  await expect(page.locator('#homeAddressLink')).toBeHidden();
  await expect(page.locator('#homeAddressMissingText')).toContainText('Adresse complète non renseignée');
  await expect(page.locator('#homeSetupHours')).toHaveText('Non renseigné');
  await expect(page.locator('#homePublicHours')).toHaveText('Non renseigné');
});

test('les portraits suivent les profils, persistent au rechargement et dans la vente rapide', async ({ page }) => {
  // Cette séquence parcourt l'accueil, la vente rapide et trois captures.
  // WebKit sur runner GitHub dépasse 15 s sans que l'interface soit bloquée.
  test.setTimeout(45_000);
  const avatarFor = { [U.j]: 'jerome.webp', [U.a]: 'anthony.webp', [U.w]: 'william.webp' };
  await page.goto('./index.html');
  await expect(page.locator('[data-user-avatar] img')).toHaveAttribute('src', `./assets/avatars/${avatarFor[U.j]}`);
  await expect(page.locator('[data-user-avatar] img')).toHaveJSProperty('naturalWidth', 256);

  await page.locator('.userPill').click();
  const options = page.locator('.vendorSelectOption');
  await expect(options).toHaveCount(3);
  for (const [userId, avatar] of Object.entries(avatarFor)) {
    const option = page.locator('.vendorSelectOption').filter({
      hasText: new RegExp(userId === U.j ? 'Jérôme' : userId === U.a ? 'Anthony' : 'William')
    });
    await expect(option.locator('.userAvatar img')).toHaveAttribute('src', `./assets/avatars/${avatar}`);
    await expect(option.locator('.userAvatar img')).toHaveJSProperty('naturalWidth', 256);
  }
  await page.locator('.vendorSelectOption').filter({ hasText: 'Anthony' }).click({ force: true });
  await expect(page.locator('#currentUserName')).toHaveText('Anthony');
  await expect(page.locator('[data-user-avatar] img')).toHaveAttribute('src', './assets/avatars/anthony.webp');
  await expect(page.locator('#missionTitle')).toContainText('Charly');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lugdurum_current_user_id'))).toBe(U.a);
  await page.screenshot({ path: test.info().outputPath(`profil-anthony-${test.info().project.name}.png`) });

  await page.reload();
  await expect(page.locator('#currentUserName')).toHaveText('Anthony');
  await expect(page.locator('[data-user-avatar] img')).toHaveAttribute('src', './assets/avatars/anthony.webp');
  await page.goto('./vente-rapide.html');
  await expect(page.locator('#saleSellerName')).toHaveText('Anthony');
  await expect(page.locator('#saleSellerBtn [data-user-avatar] img')).toHaveAttribute('src', './assets/avatars/anthony.webp');
  await page.locator('.backBtn').click();
  await expect(page.locator('#currentUserName')).toHaveText('Anthony');
  await expect(page.locator('[data-user-avatar] img')).toHaveAttribute('src', './assets/avatars/anthony.webp');

  await page.locator('.userPill').click();
  await page.locator('.vendorSelectOption').filter({ hasText: 'William' }).click({ force: true });
  await expect(page.locator('#currentUserName')).toHaveText('William');
  await expect(page.locator('[data-user-avatar] img')).toHaveAttribute('src', './assets/avatars/william.webp');
  await page.screenshot({ path: test.info().outputPath(`profil-william-${test.info().project.name}.png`) });

  await page.locator('.userPill').click();
  await page.locator('.vendorSelectOption').filter({ hasText: 'Jérôme' }).click({ force: true });
  await expect(page.locator('#currentUserName')).toHaveText('Jérôme');
  await expect(page.locator('[data-user-avatar] img')).toHaveAttribute('src', './assets/avatars/jerome.webp');
  await page.screenshot({ path: test.info().outputPath(`profil-jerome-${test.info().project.name}.png`) });
});

test('un portrait indisponible retombe sur les initiales', async ({ page }) => {
  await page.route('**/assets/avatars/anthony.webp', route => route.abort());
  await page.goto('./index.html');
  await page.locator('.userPill').click();
  await page.getByRole('button', { name: /Anthony/ }).click();
  const avatar = page.locator('[data-user-avatar]');
  await expect(avatar.locator('.userAvatarFallback')).toHaveText('A');
  await page.screenshot({ path: test.info().outputPath(`profil-repli-${test.info().project.name}.png`), fullPage: true });
});

test('les anciens paramètres URL ne remplacent pas la journée personnelle', async ({ page }) => {
  await page.goto('./index.html?selected_type=mission&selected_id=EVT_CHARLY&journee_id=J_CHARLY&mission_id=EVT_TOUR&stock_mission_id=MST_SHARED');
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  const options = await page.locator('#homeDaySelect option').allTextContents();
  expect(options.join(' ')).not.toContain('Charly');
  expect(options.join(' ')).not.toContain('Salvagny');
  for (const personalSurface of ['#statusHero', '.homeWorkflow', '#watchList']) {
    await expect(page.locator(personalSurface)).not.toContainText('Charly');
    await expect(page.locator(personalSurface)).not.toContainText('Salvagny');
  }
  await expect(page.locator('#generalPlanning')).toBeVisible();
  await expectActionContext(page, page.locator('#primaryAction'), { user: U.j, day: D.c, event: E.c });
});

test('le changement de journée actualise le contexte et le retour sans rechargement', async ({ page }) => {
  await page.goto('./index.html');
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  const selector = page.locator('#homeDaySelect');
  await selector.selectOption(D.g);
  await expect(page.locator('#missionTitle')).toContainText('Genas');
  const genasCall = await page.evaluate(id => window.__LUGDURUM_FIXTURE_STATE__.calls.find(call => call.selected_day_id === id), D.g);
  expect(genasCall.user_id).toBe(U.j);
  expect(genasCall.selected_day_id).toBe(D.g);
  expect(genasCall.work_context).toBe(true);
  await expect(page.locator('#todayRevenue')).toContainText('450');
  await expect(page.locator('#homeEventRevenueTotal')).toContainText('450');
  await expectActionContext(page, page.locator('#primaryAction'), { user: U.j, day: D.g, event: E.g, stock: 'MST_SHARED' });
  await expectActionContext(page, page.locator('#feesToolLink'), { user: U.j, day: D.g, event: E.g, stock: 'MST_SHARED' });
  await expectActionContext(page, page.locator('.workflowGrid [data-step="vente"]'), { user: U.j, day: D.g, event: E.g, stock: 'MST_SHARED' });
  await selector.selectOption(D.c);
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  await expect(page.locator('#todayRevenue')).toContainText('125');
  expect(await page.evaluate(() => performance.getEntriesByType('navigation').length)).toBe(1);
});

test('la sélection manuelle valide est restaurée après fermeture et réouverture', async ({ page }) => {
  await page.goto('./index.html');
  await page.locator('#homeDaySelect').selectOption(D.g);
  await expect(page.locator('#missionTitle')).toContainText('Genas');
  const context = page.context();
  await page.close();
  const reopenedPage = await context.newPage();
  await installFixture(reopenedPage);
  await reopenedPage.goto('./index.html');
  await expect(reopenedPage.locator('#missionTitle')).toContainText('Genas');
  await expect(reopenedPage.locator('#generalPlanning')).toBeVisible();
  await expect(reopenedPage.locator('#generalPlanning')).toContainText('Planning général Lugdurum');
  await expect(reopenedPage.locator('#missionTitle')).not.toContainText('Charly');
  await expect(reopenedPage.locator('#missionTitle')).not.toContainText('Salvagny');
});

test('les identités ne réutilisent pas une journée mémorisée d’un autre profil', async ({ page }) => {
  await page.goto('./index.html');
  await page.locator('.userPill').click({ force: true });
  await page.getByRole('button', { name: /Anthony/ }).click({ force: true });
  await expect(page.locator('#missionTitle')).toContainText('Charly');
  await expect(page.locator('#generalPlanning')).toBeVisible();
  await expectActionContext(page, page.locator('#primaryAction'), { user: U.a, day: D.ch, event: E.ch });
  await page.locator('.userPill').click({ force: true });
  await page.getByRole('button', { name: /William/ }).click({ force: true });
  await expect(page.locator('#missionTitle')).toContainText('Colombier-Saugnieu');
  await expectActionContext(page, page.locator('#primaryAction'), { user: U.w, day: D.col1, event: E.col, stock: 'MST_COLOMBIER' });
  await expect.poll(() => page.evaluate(user => localStorage.getItem('lugdurum_home_selected_journee:' + user), U.w)).toBe(D.col1);
  await page.locator('#homeDaySelect').selectOption(D.t1);
  await expect(page.locator('#missionTitle')).toContainText('La Tour de Salvagny');
  await expect(page.locator('#primaryAction')).toBeHidden();
  await expect(page.locator('.workflowGrid [data-step="vente"]')).toBeVisible();
  await expect(page.locator('.workflowGrid [data-step="missions"]')).toContainText('responsable');
  await expect.poll(() => page.evaluate(user => localStorage.getItem('lugdurum_home_selected_journee:' + user), U.w)).toBe(D.t1);
  await expect(page.locator('#generalPlanning')).toBeHidden();
  await page.locator('.userPill').click({ force: true });
  await page.getByRole('button', { name: /Jérôme/ }).click({ force: true });
  await expect(page.locator('#missionTitle')).toContainText('Communay');
});

test('la clôture J1 laisse le stock partagé disponible pour J2 et un autre évènement', async ({ page }) => {
  await page.goto('./index.html');
  const options = await page.locator('#homeDaySelect option').evaluateAll(nodes => nodes.map(node => node.value));
  expect(options).not.toContain(D.s1);
  await page.locator('#homeDaySelect').selectOption(D.g);
  await expect(page.locator('#missionTitle')).toContainText('Genas');
  await expect(page.locator('.workflowGrid')).toContainText('journée(s) partagent cette mission de stock');
  await expectActionContext(page, page.locator('.workflowGrid [data-step="vente"]'), { user: U.j, day: D.g, event: E.g, stock: 'MST_SHARED' });
  await page.locator('#homeDaySelect').selectOption(D.s2);
  await expect(page.locator('#missionTitle')).toContainText('Marché partagé');
  await expect(page.locator('#homeEventRevenue')).toBeVisible();
  await expectActionContext(page, page.locator('#feesToolLink'), { user: U.j, day: D.s2, event: E.shared, stock: 'MST_SHARED' });
});

test('les écritures locales restent intactes hors ligne et après le retour du réseau', async ({ page }) => {
  await page.goto('./index.html');
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  await page.context().setOffline(true);
  const queued = await page.evaluate(() => window.LugdurumAPI.enqueueAction('upsertTransaction', {
    transaction_id: 'E2E_OFFLINE_TX', user_id: 'U_JEROME', journee_id: 'J_COMMUNAY',
    mission_id: 'EVT_COMMUNAY', stock_mission_id: ''
  }));
  expect(queued.queued).toBe(true);
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  await expect.poll(() => page.evaluate(() => window.LugdurumAPI.getPendingWrites().some(item => item.payload?.transaction_id === 'E2E_OFFLINE_TX'))).toBe(true);
});

test('une mission de stock absente propose l’association avec le contexte de la journée', async ({ page }) => {
  await page.goto('./index.html');
  await page.locator('#homeDaySelect').selectOption(D.noStock);
  await expect(page.locator('#missionTitle')).toContainText('Marché partagé');
  await expect(page.locator('#activeStatusLabel')).toContainText('à associer');
  await expect(page.locator('.workflowGrid [data-step="missions"]')).toBeVisible();
  await expectActionContext(page, page.locator('#primaryAction'), { user: U.j, day: D.noStock, event: E.shared });
  await expect(page.locator('.workflowGrid [data-step="vente"]')).toHaveAttribute('aria-disabled', 'true');
});

test('une mission de stock non préparée propose la préparation correspondante', async ({ page }) => {
  await page.goto('./index.html');
  await page.locator('#homeDaySelect').selectOption(D.unprepared);
  await expect(page.locator('#activeStatusLabel')).toContainText('Stock à préparer');
  await expect(page.locator('#primaryAction')).toHaveAttribute('href', /preparation-stock\.html/);
  await expectActionContext(page, page.locator('#primaryAction'), { user: U.j, day: D.unprepared, event: E.shared, stock: 'MST_UNPREPARED' });
  await expect(page.locator('.workflowGrid [data-step="stock"]')).toBeVisible();
});

test('la clôture distante invalide la sélection mémorisée et garde le stock des autres journées', async ({ page }) => {
  await page.goto('./index.html');
  await page.locator('#homeDaySelect').selectOption(D.g);
  await expect(page.locator('#missionTitle')).toContainText('Genas');
  await page.evaluate(id => window.__LUGDURUM_FIXTURE_CONTROL__.setDayStatus(id, 'cloture'), D.g);
  await page.context().setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  const values = await page.locator('#homeDaySelect option').evaluateAll(nodes => nodes.map(node => node.value));
  expect(values).not.toContain(D.g);
  expect(values).toContain(D.s2);
  await page.locator('#homeDaySelect').selectOption(D.s2);
  await expect(page.locator('#missionTitle')).toContainText('Marché partagé');
  await expectActionContext(page, page.locator('#feesToolLink'), { user: U.j, day: D.s2, event: E.shared, stock: 'MST_SHARED' });
});

test('une affectation modifiée sur le serveur met à jour le parcours personnel', async ({ page }) => {
  await page.goto('./index.html');
  let optionText = await page.locator('#homeDaySelect').locator('option').allTextContents();
  expect(optionText.join(' ')).not.toContain('Charly');
  await page.evaluate(({ id, user }) => window.__LUGDURUM_FIXTURE_CONTROL__.setDaySellers(id, [user]), { id: D.ch, user: U.j });
  await page.context().setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#homeDaySelect')).toContainText('Charly');
  await page.locator('#homeDaySelect').selectOption(D.ch);
  await expect(page.locator('#missionTitle')).toContainText('Charly');
  await page.evaluate(({ id, user }) => window.__LUGDURUM_FIXTURE_CONTROL__.setDaySellers(id, [user]), { id: D.ch, user: U.a });
  await page.context().setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  optionText = await page.locator('#homeDaySelect').locator('option').allTextContents();
  expect(optionText.join(' ')).not.toContain('Charly');
});

test('plusieurs journées le même jour demandent un choix explicite', async ({ page }) => {
  await page.goto('./index.html');
  await page.evaluate(({ date, id, event, user }) => {
    const state = window.__LUGDURUM_FIXTURE_STATE__;
    window.__LUGDURUM_FIXTURE_CONTROL__.setToday(date);
    state.days.push({ journee_id: id, mission_id: event, stock_mission_id: 'MST_SHARED', date,
      jour_label: 'J2', statut: 'prevu', vendeurs_autorises: JSON.stringify([{ user_id: user }]) });
  }, { date: '2026-11-28', id: 'J_COMMUNAY_J2', event: E.c, user: U.j });
  await page.context().setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#missionTitle')).toContainText('Plusieurs journées aujourd’hui');
  const options = await page.locator('#homeDaySelect option').evaluateAll(nodes => nodes.map(node => node.value));
  expect(options).toContain(D.c);
  expect(options).toContain('J_COMMUNAY_J2');
  await page.locator('#homeDaySelect').selectOption('J_COMMUNAY_J2');
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  await expectActionContext(page, page.locator('#primaryAction'), { user: U.j, day: 'J_COMMUNAY_J2', event: E.c, stock: 'MST_SHARED' });
});

test('une journée qui arrive aujourd’hui reprend la priorité sur le futur mémorisé', async ({ page }) => {
  await page.goto('./index.html');
  await page.locator('#homeDaySelect').selectOption(D.g);
  await expect(page.locator('#missionTitle')).toContainText('Genas');
  await page.evaluate(() => window.__LUGDURUM_FIXTURE_CONTROL__.setToday('2026-11-28'));
  await page.reload();
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lugdurum_home_selected_journee:U_JEROME'))).toBe(D.c);
});

test('sans journée affectée, l’accueil affiche un état vide explicite', async ({ page }) => {
  await page.goto('./index.html');
  await page.evaluate(userId => {
    window.__LUGDURUM_FIXTURE_STATE__.days.forEach(day => {
      day.vendeurs_autorises = JSON.stringify(JSON.parse(day.vendeurs_autorises).filter(user => user.user_id !== userId));
    });
  }, U.j);
  await page.context().setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#missionTitle')).toContainText('Aucune journée de vente');
  await expect(page.locator('.workflowEmpty')).toContainText('dès qu’une journée de vente te sera affectée');
  await expect(page.locator('#homeDaySelect')).toBeDisabled();
  await expect(page.locator('#primaryAction')).toBeHidden();
});

test('une réponse retardée de Jérôme ne remplace pas le contexte après changement de profil', async ({ page }) => {
  await page.goto('./index.html');
  await page.locator('#homeDaySelect').selectOption(D.g);
  await page.locator('.userPill').click({ force: true });
  await page.getByRole('button', { name: /Anthony/ }).click({ force: true });
  await expect(page.locator('#missionTitle')).toContainText('Charly');
  await page.waitForTimeout(1800);
  await expect(page.locator('#missionTitle')).toContainText('Charly');
  await expect(page.locator('#todayRevenue')).toContainText('777');
  await expectActionContext(page, page.locator('#primaryAction'), { user: U.a, day: D.ch, event: E.ch });
  await expect(page.locator('body')).not.toContainText('Genas');
});

test('le nouveau frontend retombe sur les tables complètes avec un ancien Apps Script', async ({ page }) => {
  await page.goto('./index.html');
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  await expect(page.locator('body')).not.toContainText('Marché de Noël de Charly');
  await expect(page.locator('body')).not.toContainText('La Tour de Salvagny');
  await expect.poll(() => page.evaluate(() => window.__LUGDURUM_FIXTURE_STATE__.coreDataCalls)).toBeGreaterThan(0);
  await expect(page.locator('#todayRevenue')).toContainText('0');
});

test('le planning général ne modifie pas la journée et une journée étrangère est refusée', async ({ page }) => {
  await page.goto('./index.html');
  await expect(page.locator('#generalPlanning')).toBeVisible();
  const planningHref = await page.locator('#generalPlanning a').first().getAttribute('href');
  expect(new URL(planningHref, page.url()).search).toBe('');
  await page.locator('#homeDaySelect').evaluate((select, id) => {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = 'Journée étrangère';
    select.append(option);
    select.value = id;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }, D.ch);
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  await expect(page.locator('#activeStatusLabel')).toContainText('Journée indisponible');
  await expect(page.locator('.workflowGrid [data-step="vente"]')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('.workflowGrid [data-step="vente"]')).not.toHaveAttribute('href', /./);
  await expectActionContext(page, page.locator('#primaryAction'), { user: U.j, day: D.c, event: E.c });
});

test('une réponse réseau retardée ne rétablit pas une journée précédente', async ({ page }) => {
  await page.goto('./index.html');
  await page.locator('#homeDaySelect').selectOption(D.g);
  await page.locator('#homeDaySelect').selectOption(D.c);
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  await page.waitForTimeout(1400);
  await expect(page.locator('#missionTitle')).toContainText('Communay');
});


test('les trois paliers Noël restent compacts, proportionnels et recalculés aux seuils exacts', async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await page.goto('./index.html');
  await page.waitForFunction(() => window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalCalls > 0 && window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalRequestsInFlight === 0);
  await expect(page.locator('#collectiveGoalAmount')).toContainText('0');
  await expect(page.locator('#collectiveGoalTarget')).toContainText('15 000');
  await expect(page.locator('#collectiveGoalIndex')).toHaveText('Objectif 1/3');
  await expect(page.locator('#collectiveGoalRemaining')).toContainText('15 000');
  await expect(page.locator('#collectiveGoalMilestones')).toBeEmpty();
  await expect(page.locator('#collectiveGoalProgress .collectiveGoalMarker')).toHaveCount(2);
  await expect(page.locator('#collectiveGoal')).toHaveCount(1);
  await expect(page.locator('#collectiveGoalToggle')).toBeVisible();
  await expect(page.locator('#collectiveGoalDailyTotal')).toBeHidden();
  await page.locator('#collectiveGoalToggle').click();
  await expect(page.locator('#collectiveGoalToggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#collectiveGoalDetails')).toBeVisible();
  await expect(page.locator('#collectiveGoalDaily_U_ANTHONY')).toContainText('46,12');
  await expect(page.locator('#collectiveGoalDaily_U_JEROME')).toContainText('0,00');
  await expect(page.locator('#collectiveGoalDailyTotal')).toBeVisible();
  await expect(page.locator('#collectiveGoalDailyTotal')).toContainText('137,62');
  await page.locator('#collectiveGoalToggle').click();
  await expect(page.locator('#collectiveGoalToggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#collectiveGoalDetails')).toBeHidden();
  await expect(page.locator('#collectiveGoalDailyTotal')).toBeHidden();

  const milestones = [
    { amount: 14999.99, percent: '99 %', index: 'Objectif 1/3', target: '15 000', remaining: '0,01', previous: [], screenshot: 'objectif-noel-1-sur-3-iphone.png' },
    { amount: 15000, percent: '85 %', index: 'Objectif 2/3', target: '17 500', remaining: '2 500', previous: [15000], screenshot: 'objectif-noel-2-sur-3-iphone.png' },
    { amount: 17499.99, percent: '99 %', index: 'Objectif 2/3', target: '17 500', remaining: '0,01', previous: [15000] },
    { amount: 17500, percent: '87 %', index: 'Objectif 3/3', target: '20 000', remaining: '2 500', previous: [15000, 17500], screenshot: 'objectif-noel-3-sur-3-iphone.png' },
    { amount: 19999.99, percent: '99 %', index: 'Objectif 3/3', target: '20 000', remaining: '0,01', previous: [15000, 17500] },
    { amount: 20000, percent: '100 %', index: 'Objectif 3/3', target: '20 000', previous: [15000, 17500], complete: true, screenshot: 'objectif-noel-challenge-termine-iphone.png' },
    { amount: 22000, percent: '110 %', index: 'Objectif 3/3', target: '20 000', previous: [15000, 17500], complete: true },
    { amount: 17499.99, percent: '99 %', index: 'Objectif 2/3', target: '17 500', remaining: '0,01', previous: [15000], complete: false },
    { amount: 14999.99, percent: '99 %', index: 'Objectif 1/3', target: '15 000', remaining: '0,01', previous: [], complete: false },
    { amount: 22000, percent: '110 %', index: 'Objectif 3/3', target: '20 000', previous: [15000, 17500], complete: true },
  ];
  let expectedCalls = await page.evaluate(() => window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalCalls);
  for (const milestone of milestones) {
    await page.evaluate(value => {
      const state = window.__LUGDURUM_FIXTURE_STATE__;
      state.collectiveGoalAmount = value;
      window.dispatchEvent(new CustomEvent('lugdurum:sync-status', {
        detail: { status: 'synced', synced_count: 1, pending_count: 0 }
      }));
    }, milestone.amount);
    expectedCalls += 1;
    await expect(page.locator('#collectiveGoalPercent')).toHaveText(milestone.percent);
    await expect(page.locator('#collectiveGoalIndex')).toHaveText(milestone.index);
    await expect(page.locator('#collectiveGoalTarget')).toContainText(milestone.target);
    const expectedAmount = milestone.amount.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).replace(/[^\d,]/g, '');
    const actualAmount = await page.locator('#collectiveGoalAmount').evaluate(node => node.textContent.replace(/[^\d,]/g, ''));
    expect(actualAmount).toBe(expectedAmount);
    if (milestone.complete) await expect(page.locator('#collectiveGoalRemaining')).toContainText('Félicitations');
    else await expect(page.locator('#collectiveGoalRemaining')).toContainText(milestone.remaining);
    await page.waitForFunction(() => window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalRequestsInFlight === 0);
    await expect.poll(() => page.evaluate(() => window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalCalls)).toBe(expectedCalls);
    await expect(page.locator('#collectiveGoalMilestones .collectiveGoalMilestone')).toHaveCount(milestone.previous.length);
    const visualState = await page.evaluate(({ expectedPrevious, finalTarget }) => {
      const card = document.querySelector('#collectiveGoal');
      const track = document.querySelector('#collectiveGoalProgress');
      const fill = document.querySelector('#collectiveGoalFill');
      const labels = [...document.querySelectorAll('#collectiveGoalMilestones .collectiveGoalMilestone')];
      const ticks = [...track.querySelectorAll('.collectiveGoalMarker')];
      const rectangles = labels.map(node => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
      });
      const labelValues = labels.map(node => node.textContent.replace(/\D/g, ''));
      const tickPositions = ticks.map(node => Number.parseFloat(node.style.left));
      const tickStyles = ticks.map(node => ({ borderStyle: getComputedStyle(node).borderLeftStyle, color: getComputedStyle(node).borderLeftColor }));
      const intersects = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return {
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        cardWidth: card.clientWidth,
        cardScrollWidth: card.scrollWidth,
        titleVisible: document.querySelector('#collectiveGoalTitle').getBoundingClientRect().width > 0,
        indexVisible: document.querySelector('#collectiveGoalIndex').getBoundingClientRect().width > 0,
        percentVisible: document.querySelector('#collectiveGoalPercent').getBoundingClientRect().width > 0,
        labelsOverlap: rectangles.some((rect, index) => rectangles.slice(index + 1).some(other => intersects(rect, other))),
        labelValues,
        expectedValues: expectedPrevious.map(value => String(value)),
        tickPositions,
        expectedTickPositions: [15000, 17500].map(value => value / finalTarget * 100),
        tickStyles,
        fillWidth: Number.parseFloat(fill.style.width),
        expectedFillWidth: Math.min(100, Math.max(0, Number(document.querySelector('#collectiveGoalAmount').textContent.replace(/[^0-9,]/g, '').replace(',', '.')) / finalTarget * 100)),
        blue3d: getComputedStyle(fill).backgroundImage.includes('52, 125, 200') && getComputedStyle(fill).boxShadow.includes('inset'),
        green: card.classList.contains('is-complete') && getComputedStyle(fill).backgroundImage.includes('63, 111, 79')
      };
    }, { expectedPrevious: milestone.previous, finalTarget: 20000 });
    expect(visualState.documentWidth).toBeLessThanOrEqual(visualState.viewportWidth);
    expect(visualState.cardScrollWidth).toBeLessThanOrEqual(visualState.cardWidth);
    expect(visualState.titleVisible && visualState.indexVisible && visualState.percentVisible).toBe(true);
    expect(visualState.labelsOverlap).toBe(false);
    expect(visualState.labelValues).toEqual(visualState.expectedValues);
    expect(visualState.tickPositions).toHaveLength(2);
    expect(visualState.tickStyles.every(style => style.borderStyle === 'dashed' && style.color === 'rgba(255, 255, 255, 0.96)')).toBe(true);
    visualState.tickPositions.forEach((position, index) => {
      expect(Math.round(position * 1e4) / 1e4).toBe(Math.round(visualState.expectedTickPositions[index] * 1e4) / 1e4);
    });
    expect(Math.abs(visualState.fillWidth - visualState.expectedFillWidth)).toBeLessThan(0.02);
    expect(visualState.fillWidth).toBeGreaterThanOrEqual(0);
    expect(visualState.fillWidth).toBeLessThanOrEqual(100);
    if (milestone.complete) expect(visualState.green).toBe(true);
    else expect(visualState.blue3d).toBe(true);
    if (milestone.screenshot && testInfo.project.name === 'webkit-iphone') {
      await page.screenshot({ path: testInfo.outputPath(milestone.screenshot), fullPage: false, animations: 'disabled' });
    }
  }

  await expect(page.locator('#collectiveGoalRemaining')).toContainText('Félicitations');
  await expect(page.locator('#collectiveGoalProgress')).toHaveAttribute('aria-valuenow', '20000');
  await expect(page.locator('#collectiveGoalProgress')).toHaveAttribute('aria-valuemax', '20000');
  await expect(page.locator('#collectiveGoalAmount')).toContainText('22 000');
  await expect(page.locator('#collectiveGoal')).toHaveClass(/is-complete/);
  await page.reload();
  await expect(page.locator('#collectiveGoalPercent')).toHaveText('0 %');
  await expect(page.locator('#collectiveGoal')).not.toHaveClass(/is-pulse|is-double-shine|is-halo/);
});

test('le classement vendeur se réordonne à chaque actualisation et garde un ordre stable en cas d’égalité', async ({ page }) => {
  await page.goto('./index.html');
  await page.waitForFunction(() => window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalCalls > 0 && window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalRequestsInFlight === 0);
  await page.locator('#collectiveGoalToggle').click();
  const sellerOrder = () => page.locator('#collectiveGoalDetails [data-seller-id]').evaluateAll(nodes => nodes.map(node => node.dataset.sellerId));

  await page.evaluate(() => {
    const state = window.__LUGDURUM_FIXTURE_STATE__;
    state.collectiveGoalContributions = { U_ANTHONY: 400, U_JEROME: 400, U_WILL: 500 };
    state.collectiveGoalDailyContributions = { U_ANTHONY: 0, U_JEROME: 50000, U_WILL: 0 };
    window.dispatchEvent(new CustomEvent('lugdurum:sync-status', { detail: { status: 'synced', synced_count: 1, pending_count: 0 } }));
  });
  await page.waitForFunction(() => window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalRequestsInFlight === 0);
  await expect.poll(sellerOrder).toEqual(['U_WILL', 'U_ANTHONY', 'U_JEROME']);

  await page.evaluate(() => {
    const state = window.__LUGDURUM_FIXTURE_STATE__;
    state.collectiveGoalContributions = { U_ANTHONY: 1200, U_JEROME: 2500, U_WILL: 1200 };
    state.collectiveGoalDailyContributions = { U_ANTHONY: 9000, U_JEROME: 0, U_WILL: 9000 };
    window.dispatchEvent(new CustomEvent('lugdurum:sync-status', { detail: { status: 'synced', synced_count: 1, pending_count: 0 } }));
  });
  await page.waitForFunction(() => window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalRequestsInFlight === 0);
  await expect.poll(sellerOrder).toEqual(['U_JEROME', 'U_ANTHONY', 'U_WILL']);
  await expect(page.locator('#collectiveGoalDailyTotal')).toContainText('18 000,00');
  await expect(page.locator('#collectiveGoalDetails > :first-child')).toHaveClass('collectiveGoalDailyTotal');
  await expect(page.locator('#collectiveGoalDetails img')).toHaveCount(3);
  await page.locator('[data-seller-id="U_JEROME"]').click();
  await expect(page.locator('#sellerGoalOverlay')).toBeVisible();
  await expect(page.locator('#sellerGoalName')).toHaveText('Jérôme');
  await expect(page.locator('#sellerGoalAvatar')).toHaveAttribute('src', /jerome\.webp$/);
  await page.locator('#sellerGoalClose').click();
  expect(await page.evaluate(() => window.__LUGDURUM_FIXTURE_STATE__.sellerDetailsCalls)).toEqual(['U_JEROME']);
});

test('le nouveau frontend garde les trois paliers avec la réponse legacy de production', async ({ page }) => {
  await page.goto('./index.html');
  await page.waitForFunction(() => window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalCalls > 0 && window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalRequestsInFlight === 0);
  await page.evaluate(() => {
    const state = window.__LUGDURUM_FIXTURE_STATE__;
    state.collectiveGoalLegacyResponse = true;
    state.collectiveGoalAmount = 15000;
    window.dispatchEvent(new CustomEvent('lugdurum:sync-status', { detail: { status: 'synced', synced_count: 1, pending_count: 0 } }));
  });
  await page.waitForFunction(() => window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalRequestsInFlight === 0);
  await expect(page.locator('#collectiveGoalAmount')).toContainText('15 000');
  await expect(page.locator('#collectiveGoalIndex')).toHaveText('Objectif 2/3');
  await expect(page.locator('#collectiveGoalTarget')).toContainText('17 500');
  await expect(page.locator('#collectiveGoalMilestones')).toContainText('15 000');
  await expect(page.locator('#collectiveGoalMilestones')).not.toContainText('20 000');
});

test('total du jour : zéro valide, données incomplètes et cache de la veille', async ({ page }) => {
  await page.goto('./index.html');
  await page.locator('#collectiveGoalToggle').click();
  const total = page.locator('#collectiveGoalDailyTotal');
  await expect(total).toContainText('137,62');
  const update = async (daily) => page.evaluate(value => {
    window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalDailyContributions = value;
    window.dispatchEvent(new CustomEvent('lugdurum:sync-status', { detail: { status: 'synced', synced_count: 1, pending_count: 0 } }));
  }, daily);
  await update({ U_ANTHONY: 0, U_JEROME: 0, U_WILL: 0 });
  await expect(total).toContainText('0,00');
  await update({ U_ANTHONY: 12, U_JEROME: 0 });
  await expect(total).toHaveText('—');
  await update({ U_ANTHONY: 0.1, U_JEROME: 0.2, U_WILL: 0 });
  await expect(total).toContainText('0,30');
  await page.evaluate(() => {
    window.__LUGDURUM_FIXTURE_CONTROL__.setToday('2026-12-07');
    window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalUnavailable = true;
    window.dispatchEvent(new CustomEvent('lugdurum:sync-status', { detail: { status: 'synced', synced_count: 1, pending_count: 0 } }));
  });
  await expect(total).toHaveText('—');
});

test('un ancien cache de progression reste cohérent hors ligne sans nouvelle requête API', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    localStorage.setItem('lugdurum_collective_goal_cache_v1', JSON.stringify({
      amount: 16000,
      contributions: { U_ANTHONY: 5000, U_JEROME: 6000, U_WILL: 5000 },
      daily_contributions: { U_ANTHONY: 0, U_JEROME: 0, U_WILL: 0 },
      daily_date: '2026-11-28',
      updated_at: '2026-11-28T12:00:00.000Z',
      milestone: 75
    }));
  });
  await page.goto('./index.html');
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  await expect(page.locator('#collectiveGoalAmount')).toContainText('16 000');
  await expect(page.locator('#collectiveGoalIndex')).toHaveText('Objectif 2/3');
  await expect(page.locator('#collectiveGoalTarget')).toContainText('17 500');
  await expect(page.locator('#collectiveGoalMilestones .collectiveGoalMilestone')).toHaveCount(1);
  await expect(page.locator('#collectiveGoalMilestones')).toContainText('15 000');
  await expect(page.locator('#collectiveGoalMilestones')).not.toContainText('17 500');
  expect(await page.evaluate(() => window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalCalls)).toBe(0);
});

test('la modale vendeur reste en lecture seule et bascule entre total et journée', async ({ page }) => {
  await page.clock.install();
  await page.goto('./index.html');
  const selectedDayBeforeConsultation = await page.locator('#homeDaySelect').inputValue();
  await page.locator('#collectiveGoalToggle').click();
  await page.locator('[data-seller-id="U_ANTHONY"]').click();
  await expect(page.locator('#sellerGoalOverlay')).toBeVisible();
  await expect(page.locator('#sellerGoalName')).toHaveText('Anthony');
  await expect(page.locator('.sellerGoalPeriod button').first()).toHaveAttribute('data-period','daily');
  await expect(page.locator('.sellerGoalPeriod button').last()).toHaveAttribute('data-period','total');
  await expect(page.locator('[data-period="daily"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('[data-period="total"]')).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#sellerGoalContent')).toContainText('46,12');
  await expect(page.locator('#sellerGoalContent')).toContainText('Vanille Bleue');
  await page.locator('[data-period="total"]').click();
  await expect(page.locator('[data-period="total"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#sellerGoalContent')).toContainText('463,86');
  await expect(page.locator('#sellerGoalContent')).toContainText('Abricot Tonka');
  await expect(page.locator('.sellerGoalPayCard').first().locator('span')).toHaveText('Carte bancaire');
  await expect(page.locator('.sellerGoalPayCard').first().locator('strong')).toContainText('300,00');
  const layout = await page.locator('#sellerGoalContent').evaluate(root => {
    const label = root.querySelector('.sellerGoalPayCard > span').getBoundingClientRect();
    const amount = root.querySelector('.sellerGoalPayCard > strong').getBoundingClientRect();
    const row = root.querySelector('.saleDetailsProductRow');
    const code = row.querySelector('.saleDetailsProductCode').getBoundingClientRect();
    const name = row.querySelector('.saleDetailsProductName > span:last-child').getBoundingClientRect();
    const quantity = row.querySelector('strong').getBoundingClientRect();
    return {
      stackedPayment: amount.top > label.bottom,
      separatedProduct: code.right < name.left && name.right < quantity.left,
      noBullets: getComputedStyle(row.parentElement).listStyleType === 'none',
      cardGap: root.querySelector('.sellerGoalFormat').getBoundingClientRect().top > root.querySelector('.sellerGoalPayGrid').getBoundingClientRect().bottom
    };
  });
  expect(layout).toEqual({ stackedPayment:true, separatedProduct:true, noBullets:true, cardGap:true });
  await page.locator('[data-period="daily"]').click();
  await expect(page.locator('[data-period="daily"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#sellerGoalContent')).toContainText('Journée du');
  await expect(page.locator('#sellerGoalContent')).toContainText('46,12');
  await page.clock.fastForward(30000);
  await expect(page.locator('[data-period="daily"]')).toHaveAttribute('aria-pressed','true');
  await expect.poll(() => page.evaluate(() => window.__LUGDURUM_FIXTURE_STATE__.sellerDetailsCalls.length)).toBe(2);
  await page.locator('[data-period="total"]').click();
  await expect(page.locator('#sellerGoalContent')).toContainText('463,86');
  await page.locator('#sellerGoalClose').click();
  await expect(page.locator('#sellerGoalOverlay')).toBeHidden();
  await expect(page.locator('#collectiveGoalDetails')).toBeVisible();
  await page.clock.fastForward(60000);
  expect(await page.evaluate(() => window.__LUGDURUM_FIXTURE_STATE__.sellerDetailsCalls.length)).toBe(2);
  await page.locator('[data-seller-id="U_JEROME"]').click();
  await expect(page.locator('#sellerGoalName')).toHaveText('Jérôme');
  await expect(page.locator('[data-period="daily"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('[data-period="total"]')).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#sellerGoalAvatar')).toHaveAttribute('src', /jerome\.webp$/);
  await page.locator('#sellerGoalClose').click();
  await page.locator('[data-seller-id="U_WILL"]').click();
  await expect(page.locator('#sellerGoalName')).toHaveText('William');
  await expect(page.locator('[data-period="daily"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#sellerGoalAvatar')).toHaveAttribute('src', /william\.webp$/);
  await page.locator('#sellerGoalClose').click();
  await expect(page.locator('#collectiveGoal')).toHaveAttribute('aria-labelledby','collectiveGoalTitle');
  await expect(page.locator('#homeDaySelect')).toHaveValue(selectedDayBeforeConsultation);
  expect(await page.evaluate(() => window.__LUGDURUM_FIXTURE_STATE__.sellerDetailsCalls)).toEqual(['U_ANTHONY','U_ANTHONY','U_JEROME','U_WILL']);
});

test('le détail collectif cumule les trois vendeurs par parfum et format sans total partiel', async ({ page }) => {
  await page.clock.install();
  await page.goto('./index.html');
  await page.evaluate(() => {
    const state = window.__LUGDURUM_FIXTURE_STATE__;
    const product = (format_cl,code,name,quantity) => ({format_cl,code,name,quantity});
    state.sellerDetailsOverrides = {
      U_ANTHONY:{revenue:100.01,card:60.01,cash:40,other:0,bottles:{50:5,20:2},products:[product(50,'VB','Vanille Bleue',2),product(50,'VT','Vanille Tonka',3),product(20,'VB','Vanille Bleue',2)]},
      U_JEROME:{revenue:200.02,card:100,cash:90.02,other:10,bottles:{50:6,20:4},products:[product(50,'VB','Vanille Bleue',5),product(50,'VT','Vanille Tonka',1),product(20,'VT','Vanille Tonka',4)]},
      U_WILL:{revenue:300.03,card:200,cash:100.03,other:0,bottles:{50:4,20:5},products:[product(50,'VB','Vanille Bleue',4),product(20,'VB','Vanille Bleue',5)]}
    };
  });
  const button = page.locator('#collectiveGoalTotalDetails');
  await expect(button).toBeHidden();
  await page.locator('#collectiveGoalToggle').click();
  await expect(button).toBeVisible();
  await expect(page.locator('#collectiveGoalDetails > :last-child')).toHaveAttribute('id','collectiveGoalTotalDetails');
  await button.click();
  await expect(page.locator('#sellerGoalName')).toHaveText('Détail du total des ventes');
  await expect(page.locator('.sellerGoalPeriod')).toBeHidden();
  await expect(page.locator('#sellerGoalAvatar')).toBeHidden();
  await expect(page.locator('.sellerGoalRevenue')).toContainText('600,06');
  await expect(page.locator('.sellerGoalPayCard').first()).toContainText('360,01');
  await expect(page.locator('.sellerGoalPayCard').last()).toContainText('230,05');
  await expect(page.locator('#sellerGoalContent')).toContainText('10,00');
  const formats=page.locator('.sellerGoalFormat');
  await expect(formats.first().locator('h3')).toContainText('15 bouteilles');
  await expect(formats.last().locator('h3')).toContainText('11 bouteilles');
  await expect(formats.first().locator('.saleDetailsProductCode')).toHaveText(['VB','VT']);
  await expect(formats.first().locator('.saleDetailsProductRow > strong')).toHaveText(['×11','×4']);
  await expect(formats.last().locator('.saleDetailsProductCode')).toHaveText(['VB','VT']);
  await expect(formats.last().locator('.saleDetailsProductRow > strong')).toHaveText(['×7','×4']);
  await expect.poll(() => page.evaluate(() => window.__LUGDURUM_FIXTURE_STATE__.sellerDetailsCalls.slice().sort())).toEqual(['U_ANTHONY','U_JEROME','U_WILL']);
  await page.evaluate(() => { window.__LUGDURUM_FIXTURE_STATE__.sellerDetailsFail='U_WILL'; });
  await page.clock.fastForward(30000);
  await expect(page.locator('#sellerGoalContent')).toContainText('Aucun total partiel affiché');
  await expect(page.locator('.sellerGoalRevenue')).toHaveCount(0);
  await page.evaluate(() => { window.__LUGDURUM_FIXTURE_STATE__.sellerDetailsFail=''; });
  await page.clock.fastForward(30000);
  await expect(page.locator('.sellerGoalRevenue')).toContainText('600,06');
  await expect(page.locator('#collectiveGoalDetails > :last-child')).toHaveAttribute('id','collectiveGoalTotalDetails');
  await page.locator('#sellerGoalClose').click();
  await expect(button).toBeFocused();
  await page.locator('[data-seller-id="U_ANTHONY"]').click();
  await expect(page.locator('.sellerGoalPeriod')).toBeVisible();
  await expect(page.locator('[data-period="daily"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#sellerGoalAvatar')).toBeVisible();
});

test('conserve le dernier agrégat hors ligne et signale les ventes en attente de synchronisation', async ({ page, context }) => {
  await page.goto('./index.html');
  await expect(page.locator('#collectiveGoalAmount')).toContainText('0');
  // Le total collectif peut s’afficher avant la fin des lectures de démarrage
  // sur mobile. Attendre l’état d’accueil chargé avant de remettre le compteur
  // réseau à zéro pour ne compter que les tentatives postérieures à la coupure.
  await expect(page.locator('#missionTitle')).toContainText('Communay');
  await expect(page.locator('.lugdurumDataStateBadgeText')).toHaveText('Données en ligne');
  for (const currentPage of new Set([page, ...context.pages()])) {
    currentPage.__fixtureExternalRequests = [];
  }
  await context.setOffline(true);
  await page.evaluate(() => {
    window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalUnavailable = true;
    window.localStorage.setItem('lugdurum_pending_writes', JSON.stringify([{ id: 'Q_TEST' }]));
    window.dispatchEvent(new CustomEvent('lugdurum:sync-status', {
      detail: { status: 'pending', pending_count: 1 }
    }));
  });
  await expect(page.locator('#collectiveGoalAmount')).toContainText('0');
  await expect(page.locator('#collectiveGoalSyncState')).toContainText('ventes à synchroniser');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('lugdurum:sync-status', {
    detail: { status: 'synced', synced_count: 1, pending_count: 1 }
  })));
  await expect(page.locator('#collectiveGoalSyncState')).toContainText('ventes à synchroniser');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#collectiveGoalSyncState')).toContainText('ventes à synchroniser');
  await page.evaluate(() => {
    // Fixture only: simulate an empty queue, without sending a network request.
    window.localStorage.removeItem('lugdurum_pending_writes');
    window.dispatchEvent(new CustomEvent('lugdurum:sync-status', {
      detail: { status: 'idle', pending_count: 0 }
    }));
  });
  await expect(page.locator('#collectiveGoalSyncState')).toHaveText('Dernier total connu');
  expect(page.__fixtureExternalRequests, 'aucune tentative externe après le passage hors ligne').toEqual([]);
});


test('signale une donnée indisponible quand aucun total connu ne peut être conservé', async ({ page }) => {
  await page.goto('./index.html');
  await page.evaluate(() => {
    window.localStorage.removeItem('lugdurum_collective_goal_cache_v1');
    window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalUnavailable = true;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#collectiveGoalAmount')).toHaveText('—');
  await expect(page.locator('#collectiveGoalRemaining')).toHaveText('Total indisponible');
  await expect(page.locator('#collectiveGoalSyncState')).toHaveText('Serveur indisponible');
});

test('vente : header compact, objectif partagé, actualisation et détail vendeur', async ({ page }) => {
  await page.goto('vente-rapide.html');
  await expect(page.locator('.saleTopbar h1')).toHaveText('Vente');
  await expect(page.locator('.saleTopbar #saleSellerBtn')).toBeVisible();
  await expect(page.locator('#saleSellerName')).toHaveText('Jérôme');
  await expect(page.locator('#collectiveGoalDailyTotal')).toBeHidden();
  await expect(page.locator('#collectiveGoalAmount')).toContainText('0');
  await expect(page.locator('#collectiveGoalProgress .collectiveGoalMarker')).toHaveCount(2);
  const layout = await page.evaluate(() => {
    const header = document.querySelector('.saleTopbar').getBoundingClientRect();
    const back = document.querySelector('.saleTopbar .backBtn').getBoundingClientRect();
    const brand = document.querySelector('.saleTopbar .brandBlock').getBoundingClientRect();
    const chip = document.querySelector('#saleSellerBtn').getBoundingClientRect();
    const goal = document.querySelector('#collectiveGoal').getBoundingClientRect();
    const summary = document.querySelector('.saleSummary').getBoundingClientRect();
    return { sameRow: chip.top >= header.top && chip.bottom <= header.bottom,
      fits: back.right <= brand.left && brand.right <= chip.left && chip.right <= header.right,
      touch: back.width >= 44 && back.height >= 44 && chip.height >= 44,
      order: goal.top >= header.bottom && goal.bottom <= summary.top };
  });
  expect(layout).toEqual({ sameRow:true, fits:true, touch:true, order:true });
  await page.evaluate(() => {
    window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalAmount = 8970.77;
    window.dispatchEvent(new CustomEvent('lugdurum:sync-status', {detail:{status:'synced',pending_count:0,synced_count:1}}));
  });
  await expect(page.locator('#collectiveGoalPercent')).toHaveText('59 %');
  await expect(page.locator('#collectiveGoalAmount')).toContainText('8 970,77');
  await page.locator('#collectiveGoalToggle').click();
  await expect(page.locator('#collectiveGoalDetails')).toBeVisible();
  await expect(page.locator('#collectiveGoalDailyTotal')).toBeVisible();
  await expect(page.locator('#collectiveGoalDailyTotal')).toContainText('137,62');
  await page.locator('[data-seller-id="U_ANTHONY"]').click();
  await expect(page.locator('#sellerGoalOverlay')).toBeVisible();
  await expect(page.locator('#sellerGoalName')).toHaveText('Anthony');
  await expect(page.locator('#sellerGoalContent')).toContainText('Vanille Bleue');
  await page.locator('#sellerGoalClose').click();
  await expect(page.locator('#sellerGoalOverlay')).toBeHidden();
  await page.evaluate(() => {
    window.__LUGDURUM_FIXTURE_STATE__.collectiveGoalUnavailable = true;
    window.dispatchEvent(new CustomEvent('lugdurum:sync-status', {detail:{status:'synced',pending_count:0,synced_count:1}}));
  });
  await expect(page.locator('#collectiveGoalSyncState')).toHaveText('Dernier total connu');
  await expect(page.locator('#collectiveGoalPercent')).toHaveText('59 %');
});

test('régression accueil : contexte vendeur en ligne malgré objectif déjà en cache', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('__lugdurum_e2e_today', '2026-12-06');
    localStorage.setItem('lugdurum_collective_goal_cache_v1', JSON.stringify({
      amount: 9065.75, targets: [15000,17500,20000], milestone: 50
    }));
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('index.html');
  await expect(page.locator('#missionTitle')).toContainText('Genas');
  await expect(page.locator('#missionTitle')).not.toContainText('Connexion indisponible');
  await expect(page.locator('#lugdurumDataStateBadge')).toContainText('Données en ligne');
  await expect(page.locator('#todayRevenue')).toContainText('350');
  expect(errors.filter(message => /readCollectiveGoalCache|renderCollectiveGoal/.test(message))).toEqual([]);
});
