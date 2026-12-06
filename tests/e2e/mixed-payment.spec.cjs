const { test, expect } = require('@playwright/test');

test('Paiement mixte : la modale mobile calcule le complément CB en centimes', async ({ page }, testInfo) => {
  // Le scénario parcourt trois paiements, une reprise après rechargement et
  // une capture mobile; WebKit iPhone dépasse parfois 30 s sous charge CI.
  test.setTimeout(60000);
  await page.addInitScript(() => {
    const NativeDate = globalThis.Date;
    const fixedNow = NativeDate.parse('2026-12-05T11:00:00.000Z');
    globalThis.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [fixedNow])); }
      static now() { return fixedNow; }
    };
    localStorage.setItem('lugdurum_current_user_id', 'U_JEROME');
  });

  await page.route('**/lugdurum-api.js*', async route => {
    const fixture = `(() => {
      const missionsStock = [{ mission_id: 'MS_MIXTE', nom: 'Stock de test', statut: 'pret', stock_prepare: true }];
      const journees = [{
        journee_id: 'J_MIXTE', mission_id: 'EV_MIXTE', stock_mission_id: 'MS_MIXTE',
        date: '2026-12-05', jour_label: 'J1', statut: 'en_cours',
        vendeurs_autorises: '[{"user_id":"U_JEROME"}]'
      }];
      const missions = [{ mission_id: 'EV_MIXTE', nom: 'Marché de test', ville: 'Lyon' }];
      const catalogue = [{
        sku_id: 'LP_50', parfum_code: 'LP', parfum_nom: 'Litchi Poivre de Sichuan', format_cl: 50,
        gamme_tarif: 'standard', vendable_seul: true, composable_coffret: false,
        actif: true, visible_webapp: true, ordre_affichage: 1
      }, {
        sku_id: 'VB_50', parfum_code: 'VB', parfum_nom: 'Vanille Bleue', format_cl: 50,
        gamme_tarif: 'premium', vendable_seul: true, composable_coffret: false,
        actif: true, visible_webapp: true, ordre_affichage: 2
      }];
      const offresVente = [{
        offre_id: 'OFFRE_VB_50', libelle: 'Bouteille 50 cL', type_offre: 'bouteille',
        format_cl: 50, gamme_tarif: 'standard', prix_ttc: 31.99, prix_ht: 31.99,
        actif: true, ordre_affichage: 1
      }, {
        offre_id: 'OFFRE_VB_PREMIUM_50', libelle: 'Bouteille premium 50 cL', type_offre: 'bouteille',
        format_cl: 50, gamme_tarif: 'premium', prix_ttc: 33.99, prix_ht: 33.99,
        actif: true, ordre_affichage: 2
      }];
      window.LugdurumAPI = {
        getCurrentUserId: () => 'U_JEROME',
        setCurrentUserId() {},
        getVenteRapideData: async () => ({ catalogue, offresVente, tables: { catalogue, offresVente } }),
        getCoreData: async (keys = []) => {
          const all = { missionsStock, journees, missions, transactions: [], mouvementsStock: [] };
          return { tables: Object.fromEntries(keys.map(key => [key, all[key] || []])) };
        },
        getPendingWritesCount: () => 0
      };
    })();`;
    await route.fulfill({ contentType: 'application/javascript', body: fixture });
  });

  await page.goto('vente-rapide.html?journee_id=J_MIXTE&stock_mission_id=MS_MIXTE');
  const product = page.locator('.productBtn[data-sku="LP_50"]');
  await expect(product).toBeVisible();
  await expect(page.locator('.daySalesHint')).toHaveText('Détail');
  await expect(page.locator('#eventRevenueStatus')).toHaveText('0 ticket · Détail');
  await expect(page.locator('.eventRevenueLabel')).toHaveText('CA événement');
  const summaryLayout = await page.locator('#eventRevenueStrip').evaluate(strip => {
    const rect = strip.getBoundingClientRect();
    const label = strip.querySelector('.eventRevenueText').getBoundingClientRect();
    const amount = strip.querySelector('strong').getBoundingClientRect();
    return { noOverlap: label.right <= amount.left, amountInside: amount.right <= rect.right,
      height: rect.height, detailSingleLine: document.querySelector('.daySalesHint').getBoundingClientRect().height <=
        parseFloat(getComputedStyle(document.querySelector('.daySalesHint')).lineHeight) + 1 };
  });
  expect(summaryLayout.noOverlap).toBe(true);
  expect(summaryLayout.amountInside).toBe(true);
  expect(summaryLayout.height).toBeLessThan(80);
  expect(summaryLayout.detailSingleLine).toBe(true);
  await page.locator('#openDayDetailsBtn').click();
  await expect(page.locator('#dayDetailsOverlay')).toBeVisible();
  await page.locator('#closeDayDetailsBtn').click();
  await page.locator('#eventRevenueStrip').click();
  await expect(page.locator('#dayDetailsOverlay')).toBeVisible();
  await page.locator('#closeDayDetailsBtn').click();
  await product.click();
  await expect(page.locator('#ticketPanelTotal')).toContainText('31,99');

  const paymentButtons = page.locator('.paymentBtn');
  await expect(paymentButtons).toHaveCount(4);
  const positions = await paymentButtons.evaluateAll(buttons =>
    buttons.map(button => {
      const rect = button.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width };
    })
  );
  expect(Math.abs(positions[0].y - positions[1].y)).toBeLessThan(2);
  expect(Math.abs(positions[2].y - positions[3].y)).toBeLessThan(2);
  expect(positions[1].x).toBeGreaterThan(positions[0].x);

  await page.getByRole('button', { name: 'Mixte' }).click();
  const dialog = page.getByRole('dialog', { name: 'Paiement mixte' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('#mixedPaymentTotal')).toContainText('31,99');
  await expect(page.locator('#mixedCardAmount')).toContainText('31,99');

  const cash = page.locator('#mixedCashInput');
  const cheque = page.locator('#mixedChequeInput');
  await expect(cash).toHaveValue('');
  await expect(cheque).toHaveValue('');
  await cash.click();
  await cash.pressSequentially('20');
  await expect(cash).toHaveValue('20');
  await cheque.fill('0.00');
  await cash.click();
  await expect(cash).toHaveValue('20');
  await cheque.click();
  await expect(cheque).toHaveValue('');
  await cash.fill('0');
  await cheque.click();
  await cash.click();
  await expect(cash).toHaveValue('');
  await cash.pressSequentially('20');
  await expect(page.locator('#mixedCardAmount')).toContainText('11,99');
  await expect(page.locator('#mixedPaymentRemaining')).toHaveText(/Reste à répartir\s*:\s*0(?:,00)?\s*€/);
  await expect(page.locator('#mixedPaymentConfirmBtn')).toBeEnabled();

  const card = page.locator('#mixedCardOverrideInput');
  await card.fill('10.00');
  await expect(page.locator('#mixedCardAmount')).toHaveText(/10\s*€/);
  await expect(page.locator('#mixedDiscountRecap')).toHaveText(/Total à encaisser\s*:\s*30\s*€/);
  await expect(page.locator('#mixedDiscountRecap')).toContainText('1,99');
  await expect(page.locator('#mixedPaymentConfirmBtn')).toBeEnabled();
  await card.fill('12.00');
  await expect(page.locator('#mixedPaymentConfirmBtn')).toBeDisabled();
  await card.fill('-1.00');
  await expect(page.locator('#mixedPaymentConfirmBtn')).toBeDisabled();
  await card.fill('');
  await expect(page.locator('#mixedCardAmount')).toContainText('11,99');
  await expect(page.locator('#mixedDiscountRecap')).toBeHidden();

  await page.screenshot({
    path: testInfo.outputPath(`paiement-mixte-${testInfo.project.name}.png`),
    fullPage: false,
    animations: 'disabled'
  });

  await page.locator('#mixedCashInput').fill('31.99');
  await expect(page.locator('#mixedPaymentRemaining')).toContainText('au moins deux moyens');
  await expect(page.locator('#mixedPaymentConfirmBtn')).toBeDisabled();

  await page.locator('#mixedCashInput').fill('32.00');
  await expect(page.locator('#mixedPaymentRemaining')).toContainText('dépassent le total');
  await expect(page.locator('#mixedPaymentConfirmBtn')).toBeDisabled();

  await page.locator('#mixedCashInput').fill('-1.00');
  await expect(page.locator('#mixedPaymentConfirmBtn')).toBeDisabled();

  // Reproduction exacte de l'incident terrain du 6 décembre.
  await page.locator('#mixedPaymentCancelBtn').click();
  await page.locator('.productBtn[data-sku="VB_50"]').click();
  await expect(page.locator('#ticketPanelTotal')).toContainText('65,98');
  await page.getByRole('button', { name: 'Mixte' }).click();
  await cash.fill('50');
  await expect(page.locator('#mixedCardAmount')).toContainText('15,98');
  await card.fill('10');
  await expect(page.locator('#mixedCardAmount')).toHaveText(/10\s*€/);
  await expect(page.locator('#mixedDiscountRecap')).toHaveText(/Total à encaisser\s*:\s*60\s*€.*Remise\s*:\s*5,98\s*€/);
  await expect(page.locator('#mixedPaymentConfirmBtn')).toBeEnabled();

  // Une tentative de l'ancienne version, déjà partiellement encaissée.
  await page.evaluate(() => {
    const transaction = {
      transaction_id: 'TX_OLD_MIXED', mode_paiement: 'MIXTE',
      paiement_statut: 'PARTIELLEMENT_PAYE', statut: 'paiement_en_attente',
      paiement_provider: 'SUMUP', user_id: 'U_JEROME', journee_id: 'J_MIXTE',
      mission_id: 'EV_MIXTE', stock_mission_id: 'MS_MIXTE',
      total_catalogue_ttc: 65.98, total_encaisse_ttc: 50, montant_esp: 50,
      montant_chq: 0, montant_cb: 0,
      paiement_repartition_prevue_json: JSON.stringify({ especes: 50, cheque: 0, cb: 15.98 }),
      detail_ticket: JSON.stringify([
        { item_id: 'LP', type: 'bottle', sku_id: 'LP_50', parfum_code: 'LP', parfum_nom: 'Litchi', format_cl: 50, quantite: 1, prix_unitaire_ttc: 31.99 },
        { item_id: 'VB', type: 'bottle', sku_id: 'VB_50', parfum_code: 'VB', parfum_nom: 'Vanille', format_cl: 50, quantite: 1, prix_unitaire_ttc: 33.99 }
      ])
    };
    localStorage.setItem('lugdurum_mixed_payment_partial', JSON.stringify({
      transaction, sumup_resolution_status: 'FAILED', saved_at: new Date().toISOString()
    }));
  });
  await page.reload();
  await expect(page.locator('#ticketPanelTotal')).toContainText('65,98');
  await expect(page.locator('#mixedResumeBtn')).toBeVisible();
  await page.locator('#mixedResumeBtn').click();
  await expect(dialog).toBeVisible();
  await expect(cash).toHaveValue('50.00');
  await expect(cash).toHaveJSProperty('readOnly', true);
  await expect(card).toHaveValue('15.98');
  await card.fill('10');
  await expect(page.locator('#mixedDiscountRecap')).toContainText('5,98');
  await page.locator('#mixedPaymentCancelBtn').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#mixedResumeBtn')).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('lugdurum_mixed_payment_partial')));
  expect(saved.transaction.transaction_id).toBe('TX_OLD_MIXED');
  expect(saved.transaction.montant_esp).toBe(50);
});
