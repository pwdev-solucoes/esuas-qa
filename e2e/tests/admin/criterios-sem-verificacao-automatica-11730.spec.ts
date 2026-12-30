import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth';
import { dismissPlatformUpdates } from '../../helpers/platform-updates';
import { openListFilters } from '../../helpers/list-filter-card';

/**
 * HU #11730 — critérios sem verificação automática (Painel Global › Benefícios). Spec MANUAL no project `chromium`,
 * no máximo 2 logins:
 *  - Administrador: sessão herdada (`.auth/super-admin.json`) — CA03, CA01, CA02, CA06, CA09, CA11, CA05, CA04, CA07;
 *  - Operacional Global (`E2E_ADMIN_OPERADOR_CPF`/`_PASSWORD`) — CA10, CA09 sem 403 e regressão do filtro Município
 *    em solicitações e municipais aprovados (#11728); um único login.
 * Massa: `E2EDescriptiveCriteria11730Seeder` (UUIDs `…11730NNN`) — reaplique antes de cada rodada (o CA04 muda o
 * …11730113 e o CA10 o …11730103). Textos de critério fictícios; nenhum CPF, senha ou nome real aqui. Com
 * CAPTURE_EVIDENCE=1 grava um print por CA em
 * `e2e/reports/11730-criterios-sem-verificacao-automatica-acceptance/screenshots/` (raiz do meta-repo).
 */

const SHOTS = path.resolve(
  __dirname,
  '..', '..', '..', '..',
  'e2e', 'reports', '11730-criterios-sem-verificacao-automatica-acceptance', 'screenshots',
);

const uuid = (n: number): string => `00000000-0000-4000-8000-000011730${String(n).padStart(3, '0')}`;
const NATIONAL = uuid(103);
const PECUNIA = uuid(113);
const AWAITING = uuid(123);
const REJECTED = uuid(133);
const OTHER_TENANT = uuid(143);
const PECUNIA_BENEFIT = uuid(11);
const TENANT_A = process.env.E2E_TENANT_UUID ?? '00000000-0000-4000-8000-0000000000c1';
const TICKET = 'GLPI #12001';

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: 'serial' });

/** O layout do admin rola num contêiner interno: com `focus`, rola até a parte que prova o CA antes do print. */
async function shot(page: Page, name: string, focus?: Locator): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== '1') return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  if (focus) await focus.scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

async function openList(page: Page): Promise<void> {
  await page.goto('/app/descriptive-criteria');
  await dismissPlatformUpdates(page);
  await expect(page, 'sessão ativa (sem cair no login)').not.toHaveURL(/\/auth\/login/);
  await expect(page.getByTestId('descriptive-criteria-table')).toBeVisible({ timeout: 15_000 });
}

const row = (page: Page, id: string): Locator => page.getByTestId(`descriptive-criterion-row-${id}`);

async function evaluate(page: Page, id: string): Promise<Locator> {
  await page.getByTestId(`descriptive-criterion-evaluate-${id}`).click();
  const sheet = page.getByTestId('descriptive-criterion-review-sheet');
  await expect(sheet).toBeVisible();
  return sheet;
}

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

const today = (): string => new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

test.describe('HU #11730 — critérios sem verificação automática (Painel Global)', () => {
  test('CA03 — destaque "3" no grupo Benefícios e no item; faixa "3 critérios novos a avaliar"', async ({ page }) => {
    await openList(page);
    await expect(page.getByTestId('menu-group-badge-beneficios')).toHaveText('3', { timeout: 10_000 });
    await expect(page.getByTestId('menu-badge-descriptive-criteria')).toHaveText('3');
    await expect(page.getByTestId('descriptive-criteria-new-banner')).toContainText('3 critérios novos a avaliar');
    // O menu lateral rola à parte: leva o item "Critérios sem verificação automática" (com o destaque) para a vista.
    await shot(page, 'CA03-destaque-3-no-menu-e-faixa', page.getByTestId('menu-badge-descriptive-criteria'));
  });

  test('CA01 — critério do município entra na lista como Novo, com benefício, município, competência, data e autor', async ({ page }) => {
    await openList(page);
    const line = row(page, PECUNIA);
    await expect(line).toContainText('ambulante remanejado do local de comercialização pela prefeitura');
    await expect(line).toContainText('Auxílio pecúnia E2E');
    await expect(line).toContainText('E2E CadÚnico');
    await expect(line).toContainText('a partir de 01/01/2027');
    await expect(line).toContainText('01/12/2026');
    await expect(line).toContainText('por E2E Master');
    await expect(page.getByTestId(`descriptive-criterion-status-${PECUNIA}`)).toContainText('Novo');
    await shot(page, 'CA01-criterio-do-municipio-novo', line);
  });

  test('CA02 e CA06 — origem da solicitação aguardando; competência excluída e solicitação recusada continuam na lista', async ({ page }) => {
    await openList(page);
    await expect(page.getByTestId(`descriptive-criterion-origin-${AWAITING}`)).toContainText('Solicitação aguardando análise');
    await shot(page, 'CA02-solicitacao-aguardando-analise', row(page, AWAITING));
    await expect(page.getByTestId(`descriptive-criterion-origin-${OTHER_TENANT}`)).toContainText('Competência excluída');
    await expect(page.getByTestId(`descriptive-criterion-origin-${REJECTED}`)).toContainText('Solicitação recusada');
    await shot(page, 'CA06-competencia-excluida-e-solicitacao-recusada', row(page, OTHER_TENANT));
  });

  test('CA09 — filtro pelo município A: nenhum item do município B nem nacional', async ({ page }) => {
    await openList(page);
    await openListFilters(page);
    await page.getByTestId('descriptive-criteria-filter-tenant').getByTestId('geo-layer-tenant-combobox').click();
    await page.getByTestId('geo-layer-tenant-search').fill('CadÚnico');
    await page.getByTestId(`geo-layer-tenant-option-${TENANT_A}`).click();
    await expect(row(page, OTHER_TENANT)).toHaveCount(0, { timeout: 10_000 });
    await expect(row(page, NATIONAL)).toHaveCount(0);
    await expect(row(page, PECUNIA)).toBeVisible();
    await expect(row(page, AWAITING)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`tenant=${TENANT_A}`));
    await shot(page, 'CA09-filtro-municipio-a-sem-b-nem-nacional');
  });

  test('CA11 — consulta dos critérios verificáveis existentes, com o rótulo de cada um', async ({ page }) => {
    await openList(page);
    await page.getByTestId('descriptive-criteria-verifiable-open').click();
    const dialog = page.getByTestId('verifiable-criteria-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('verifiable-criteria-list')).toBeVisible({ timeout: 10_000 });
    expect(await dialog.locator('[data-testid^="verifiable-criterion-"]').count()).toBeGreaterThan(3);
    await expect(dialog.getByTestId('verifiable-criterion-resides_in_municipality')).toBeVisible();
    await shot(page, 'CA11-criterios-verificaveis-existentes');
  });

  test('CA05 — "Não será automatizado" sem motivo não salva; a situação continua Novo', async ({ page }) => {
    await openList(page);
    const sheet = await evaluate(page, NATIONAL);
    await sheet.getByTestId('descriptive-criterion-target-wont_automate').check();
    await sheet.getByTestId('descriptive-criterion-save').click();
    await expect(sheet.getByTestId('descriptive-criterion-reason-error')).toBeVisible();
    await expect(sheet.getByTestId('descriptive-criterion-current-status')).toContainText('Novo');
    await shot(page, 'CA05-motivo-obrigatorio');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId(`descriptive-criterion-status-${NATIONAL}`)).toContainText('Novo');
  });

  test('CA04 — "Vai virar critério verificável" com o chamado: registrado com nome e data, destaque cai para 2', async ({ page }) => {
    await openList(page);
    let sheet = await evaluate(page, PECUNIA);
    await sheet.getByTestId('descriptive-criterion-target-will_automate').check();
    await sheet.getByTestId('descriptive-criterion-ticket').fill(TICKET);
    await shot(page, 'CA04-marcar-com-chamado');
    await sheet.getByTestId('descriptive-criterion-save').click();
    await expect(page.getByTestId(`descriptive-criterion-status-${PECUNIA}`)).toContainText('Vai virar critério verificável', { timeout: 10_000 });
    await expect(page.getByTestId('menu-badge-descriptive-criteria')).toHaveText('2');
    await expect(page.getByTestId('menu-group-badge-beneficios')).toHaveText('2');

    sheet = await evaluate(page, PECUNIA);
    await expect(sheet.getByTestId('descriptive-criterion-current-status')).toContainText(TICKET);
    await expect(sheet.getByTestId('descriptive-criterion-last-review')).toContainText('Última avaliação por');
    await expect(sheet.getByTestId('descriptive-criterion-last-review')).toContainText(today());
    await shot(page, 'CA04-registrado-com-chamado-nome-e-data');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await shot(page, 'CA04-destaque-2-no-menu', page.getByTestId('menu-badge-descriptive-criteria'));
  });

  test('CA07 — a competência do Auxílio pecúnia E2E continua com o critério descritivo original', async ({ page }) => {
    await page.goto(`/app/municipal-benefits/${PECUNIA_BENEFIT}`);
    await dismissPlatformUpdates(page);
    await expect(page.getByTestId('municipal-benefit-header')).toContainText('Auxílio pecúnia E2E', { timeout: 15_000 });
    const text = page.getByText('ambulante remanejado do local de comercialização pela prefeitura').first();
    await expect(text).toBeVisible({ timeout: 10_000 });
    await shot(page, 'CA07-competencia-com-criterio-descritivo-original', text);
  });

  test.describe('Operacional Global', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    // Um único login para o bloco (throttle do login): a mesma página serve ao CA10, ao CA09 e à regressão.
    let page: Page;
    const forbidden: string[] = [];

    test.beforeAll(async ({ browser, baseURL }) => {
      page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 } });
      page.on('response', (res) => {
        if (res.status() === 403) forbidden.push(new URL(res.url()).pathname);
      });
      await page.goto('/auth/login');
      await page.locator('input#cpf').fill(credential('E2E_ADMIN_OPERADOR_CPF'));
      await page.locator('input#password').fill(credential('E2E_ADMIN_OPERADOR_PASSWORD'));
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(/\/app/);
    });

    test.afterAll(async () => {
      await page.close();
    });

    test('CA10 — o Operacional Global muda o item para "Em avaliação" com o nome dele e a data', async () => {
      await openList(page);
      let sheet = await evaluate(page, NATIONAL);
      await sheet.getByTestId('descriptive-criterion-target-in_review').check();
      await sheet.getByTestId('descriptive-criterion-save').click();
      await expect(page.getByTestId(`descriptive-criterion-status-${NATIONAL}`)).toContainText('Em avaliação', { timeout: 10_000 });

      sheet = await evaluate(page, NATIONAL);
      const last = sheet.getByTestId('descriptive-criterion-last-review');
      await expect(last).toContainText('Última avaliação por');
      await expect(last).toContainText(today());
      await expect(last).not.toContainText('E2E Super Admin');
      await shot(page, 'CA10-operacional-global-em-avaliacao');
      await page.keyboard.press('Escape');

      // RN08 para o Operacional Global: a consulta dos verificáveis abre (precisa de `national-benefits.index`).
      await page.getByTestId('descriptive-criteria-verifiable-open').click();
      await expect(page.getByTestId('verifiable-criteria-list')).toBeVisible({ timeout: 10_000 });
      await shot(page, 'CA10-operacional-global-consulta-verificaveis');
    });

    test('CA09 — o Operacional Global filtra pelo município A sem 403', async () => {
      await openList(page);
      await openListFilters(page);
      await page.getByTestId('descriptive-criteria-filter-tenant').getByTestId('geo-layer-tenant-combobox').click();
      await page.getByTestId('geo-layer-tenant-search').fill('CadÚnico');
      await page.waitForTimeout(700);
      await page.getByTestId(`geo-layer-tenant-option-${TENANT_A}`).click();
      await page.waitForTimeout(700);
      await expect(row(page, OTHER_TENANT)).toHaveCount(0, { timeout: 10_000 });
      await expect(row(page, NATIONAL)).toHaveCount(0);
      await expect(row(page, PECUNIA)).toBeVisible();
      await expect(page).not.toHaveURL(/\/403/);
      expect(forbidden.filter((p) => p.endsWith('/api/tenants'))).toEqual([]);
      await shot(page, 'CA09-operacional-global-filtro-municipio', row(page, PECUNIA));
    });

    test('regressão — o filtro Município abre sem 403 em solicitações e municipais aprovados', async () => {
      const screens: Array<{ path: string; filter: string }> = [
        { path: '/app/benefit-requests', filter: 'benefit-requests-filter-tenant' },
        { path: '/app/municipal-benefits', filter: 'municipal-benefits-filter-tenant' },
      ];
      for (const screen of screens) {
        await page.goto(screen.path);
        await dismissPlatformUpdates(page);
        await openListFilters(page);
        const combo = page.getByTestId(screen.filter).getByTestId('geo-layer-tenant-combobox');
        await expect(combo).toBeVisible({ timeout: 15_000 });
        await combo.click();
        await page.getByTestId('geo-layer-tenant-search').fill('CadÚnico');
        await page.waitForTimeout(700);
        await page.getByTestId(`geo-layer-tenant-option-${TENANT_A}`).click();
        await page.waitForTimeout(700);
        await expect(combo).toContainText('CadÚnico');
        await expect(page).not.toHaveURL(/\/403/);
      }
      expect(forbidden.filter((p) => p.endsWith('/api/tenants'))).toEqual([]);
    });
  });
});
