import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth';
import { dismissPlatformUpdates } from '../../helpers/platform-updates';
import { openListFilters } from '../../helpers/list-filter-card';

/**
 * HU #11725 — salário mínimo com vigências no Painel Global (Benefícios › Salário mínimo).
 * Spec MANUAL no project `chromium`: o Administrador vem da sessão herdada (`.auth/super-admin.json`); o
 * Operacional Global entra por `E2E_ADMIN_OPERADOR_CPF`/`E2E_ADMIN_OPERADOR_PASSWORD` (variáveis inline).
 * Massa: `E2EMinimumWage11725Seeder` (2019-01-01 R$ 998,00; 2024 e 2025 reais; 01/06 do ano seguinte R$ 1.650,00;
 * sem 01/01 do ano seguinte). Reaplique o seeder antes de cada rodada. Datas relativas ao ano corrente.
 * Ordem (serial): CA08 exclui o futuro ANTES do CA01 registrar o 01/01 do ano seguinte — assim o novo fica sem fim.
 * Prints só com CAPTURE_EVIDENCE=1, em `e2e/reports/11725-…-acceptance/screenshots/` (raiz do meta-repo).
 */

const SHOTS = path.resolve(
  __dirname,
  '..', '..', '..', '..',
  'e2e', 'reports', '11725-salario-minimo-vigencias-acceptance', 'screenshots',
);

const YEAR = new Date().getFullYear();
const NEXT = YEAR + 1;
const FUTURE = `${NEXT}-06-01`;
const NEW_START = `${NEXT}-01-01`;
const ORIENTATION = 'Este valor já vigorou. Corrija o valor em vez de excluí-lo.';

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: 'serial' });

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== '1') return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

async function openList(page: Page): Promise<void> {
  await page.goto('/app/minimum-wages');
  await dismissPlatformUpdates(page);
  await expect(page, 'sessão ativa (sem cair no login)').not.toHaveURL(/\/auth\/login/);
  await expect(page.getByTestId('mw-row-2025-01-01')).toBeVisible({ timeout: 15_000 });
}

async function pickDate(page: Page, iso: string, month: string): Promise<void> {
  await page.locator('button#mw-starts-on').click();
  await page.locator('[aria-label="Ano"]').click();
  await page.getByRole('option', { name: iso.slice(0, 4), exact: true }).click();
  await page.locator('[aria-label="Mês"]').click();
  await page.getByRole('option', { name: month, exact: true }).click();
  await page.locator(`[data-reka-calendar-cell-trigger][data-value="${iso}"]`).click();
}

async function openNewForm(page: Page): Promise<void> {
  await page.getByTestId('mw-new').click();
  await expect(page.getByTestId('mw-form-sheet')).toBeVisible();
  await page.waitForTimeout(800);
}

async function rowAction(page: Page, startsOn: string, action: string): Promise<void> {
  await page.getByTestId(`mw-row-${startsOn}`).getByTestId('mw-actions-trigger').click();
  await page.getByTestId(action).click();
}

async function platformEvents(page: Page): Promise<void> {
  await page.goto('/app/platform-audits');
  await dismissPlatformUpdates(page);
  await openListFilters(page);
  await page.getByTestId('platform-audits-log-name').fill('minimum_wage');
  await expect(page.getByTestId('audit-entry').first()).toBeVisible({ timeout: 15_000 });
}

test.describe('HU #11725 — Salário mínimo com vigências (Painel Global)', () => {
  test('CA08 — valor futuro pode ser excluído e a exclusão consta em Eventos de plataforma', async ({ page }) => {
    await openList(page);
    await expect(page.getByTestId(`mw-row-${FUTURE}`)).toBeVisible();
    await expect(page.getByTestId('mw-row-2025-01-01').getByTestId('mw-ends-on')).toContainText(`31/05/${NEXT}`);
    await shot(page, 'ca08-antes-da-exclusao');

    await rowAction(page, FUTURE, 'mw-action-delete');
    await expect(page.getByTestId('mw-delete-dialog')).toBeVisible();
    await shot(page, 'ca08-dialogo-exclusao');
    await page.getByTestId('mw-delete-confirm').click();

    await expect(page.getByTestId(`mw-row-${FUTURE}`)).toHaveCount(0);
    await expect(page.getByTestId('mw-row-2025-01-01').getByTestId('mw-ends-on')).toContainText('Sem data de fim');
    await shot(page, 'ca08-depois-da-exclusao');

    await platformEvents(page);
    const removed = page.getByTestId('audit-entry').filter({ hasText: 'Registro removido' }).first();
    await expect(removed).toBeVisible();
    await expect(removed).toContainText('Salários mínimos');
    await shot(page, 'ca08-eventos-de-plataforma');
  });

  test('CA01 — registrar novo valor: o anterior termina na véspera e o novo é Futuro, sem fim', async ({ page }) => {
    await openList(page);
    await expect(page.getByTestId(`mw-row-${NEW_START}`)).toHaveCount(0);
    await openNewForm(page);
    await pickDate(page, NEW_START, 'Janeiro');
    await page.locator('input#mw-amount').fill('1600,00');
    await shot(page, 'ca01-formulario');
    await page.getByTestId('mw-form-save').click();

    const row = page.getByTestId(`mw-row-${NEW_START}`);
    await expect(row.getByTestId('mw-status-scheduled')).toBeVisible({ timeout: 10_000 });
    await expect(row.getByTestId('mw-ends-on')).toContainText('Sem data de fim');
    await expect(row.getByTestId('mw-amount')).toContainText('1.600,00');
    await expect(page.getByTestId('mw-row-2025-01-01').getByTestId('mw-ends-on')).toContainText(`31/12/${YEAR}`);
    await expect(page.getByTestId('mw-current-amount')).toContainText('1.518,00');
    await shot(page, 'ca01-lista-com-vigencias');
  });

  test('CA04 — data de início repetida é recusada com a mensagem no campo', async ({ page }) => {
    await openList(page);
    await openNewForm(page);
    await pickDate(page, '2025-01-01', 'Janeiro');
    await page.locator('input#mw-amount').fill('1700,00');
    await page.getByTestId('mw-form-save').click();
    await expect(page.getByTestId('mw-starts-on-error')).toContainText('Já existe valor com essa data de início.');
    await shot(page, 'ca04-data-repetida');
    await page.getByTestId('mw-form-cancel').click();
    await expect(page.getByTestId('mw-table').locator('[data-testid^="mw-row-2025-01-01"]')).toHaveCount(1);
  });

  test('CA05 — valor zero é recusado com "O valor precisa ser positivo."', async ({ page }) => {
    await openList(page);
    await openNewForm(page);
    await pickDate(page, `${NEXT + 1}-01-01`, 'Janeiro');
    await page.locator('input#mw-amount').fill('0');
    await page.getByTestId('mw-form-save').click();
    await expect(page.getByTestId('mw-amount-server-error')).toContainText('O valor precisa ser positivo.');
    await shot(page, 'ca05-valor-zero');
    await page.getByTestId('mw-form-cancel').click();
    await expect(page.getByTestId(`mw-row-${NEXT + 1}-01-01`)).toHaveCount(0);
  });

  test('CA06 — correção auditada: Histórico de alterações e Eventos de plataforma', async ({ page }) => {
    await openList(page);
    await expect(page.getByTestId('mw-row-2019-01-01').getByTestId('mw-amount')).toContainText('998,00');
    await rowAction(page, '2019-01-01', 'mw-action-correct');
    await expect(page.getByTestId('mw-form-sheet')).toBeVisible();
    await expect(page.getByTestId('mw-starts-on-readonly')).toBeVisible();
    await page.waitForTimeout(800);
    await page.locator('input#mw-amount').fill('1000,00');
    await shot(page, 'ca06-corrigir-valor');
    await page.getByTestId('mw-form-save').click();
    await expect(page.getByTestId('mw-row-2019-01-01').getByTestId('mw-amount')).toContainText('1.000,00', {
      timeout: 10_000,
    });
    await expect(page.getByTestId('mw-current-amount')).toContainText('1.518,00');

    await rowAction(page, '2019-01-01', 'mw-action-history');
    const corrected = page.getByTestId('mw-history').getByTestId('mw-history-corrected').first();
    await expect(corrected).toBeVisible({ timeout: 10_000 });
    await expect(corrected.getByTestId('mw-history-event')).toContainText('Correção');
    await expect(corrected.getByTestId('mw-history-change-amount')).toContainText('R$ 998,00');
    await expect(corrected.getByTestId('mw-history-change-amount')).toContainText('R$ 1.000,00');
    await expect(corrected.getByTestId('mw-history-author')).not.toBeEmpty();
    await shot(page, 'ca06-historico-de-alteracoes');
    await page.keyboard.press('Escape');

    await platformEvents(page);
    const event = page.getByTestId('audit-entry').filter({ hasText: 'Correção' }).first();
    await expect(event).toBeVisible();
    await expect(event).toContainText('Salários mínimos');
    await shot(page, 'ca06-eventos-de-plataforma');
  });

  test('CA07 — valor que já vigorou não oferece Excluir e orienta a corrigir', async ({ page }) => {
    await openList(page);
    await page.getByTestId('mw-row-2025-01-01').getByTestId('mw-actions-trigger').click();
    await expect(page.getByTestId('mw-action-delete-unavailable')).toBeVisible();
    await expect(page.getByTestId('mw-action-delete')).toHaveCount(0);
    await expect(page.getByText(ORIENTATION)).toBeVisible();
    await shot(page, 'ca07-excluir-indisponivel');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('mw-row-2025-01-01')).toBeVisible();
  });

  test.describe('Operacional Global', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('CA09 — o Operacional Global só consulta: sem "Registrar valor" e sem ações', async ({ page }) => {
      await page.goto('/auth/login');
      await page.locator('input#cpf').fill(process.env.E2E_ADMIN_OPERADOR_CPF ?? '');
      await page.locator('input#password').fill(process.env.E2E_ADMIN_OPERADOR_PASSWORD ?? '');
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(/\/app/);
      await dismissPlatformUpdates(page);
      await page.locator('aside nav button:has-text("Salário mínimo")').click();
      await expect(page).toHaveURL(/\/app\/minimum-wages/);
      await dismissPlatformUpdates(page);

      await expect(page.getByTestId('mw-row-2025-01-01')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('mw-current')).toBeVisible();
      await expect(page.getByTestId('mw-new')).toHaveCount(0);
      await expect(page.getByTestId('mw-actions-header')).toHaveCount(0);
      await expect(page.getByTestId('mw-actions-trigger')).toHaveCount(0);
      await shot(page, 'ca09-operacional-global-somente-consulta');
    });
  });
});
