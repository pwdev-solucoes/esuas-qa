import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth';
import { CLIENT_BASE_URL, loginAsTenantUser, TENANT_UUID } from '../../fixtures/tenant-auth';
import { dismissPlatformUpdates } from '../../helpers/platform-updates';

/**
 * HU #11726 — benefícios nacionais com competências no Painel Global (Benefícios › Benefícios nacionais).
 * Spec MANUAL no project `chromium`: o Administrador vem da sessão herdada (`.auth/super-admin.json`); o Operacional
 * Global entra por `E2E_ADMIN_OPERADOR_CPF`/`E2E_ADMIN_OPERADOR_PASSWORD`; o Master do município (CA12, só API) por
 * `E2E_CLIENT_MASTER_CPF`/`E2E_CLIENT_MASTER_PASSWORD` no client (`CLIENT_BASE_URL`). Variáveis inline.
 * Massa: `E2ENationalBenefits11726Seeder` (UUIDs `…11726NNN`) — reaplique antes de cada rodada; ela também remove os
 * benefícios `E2E 11726 …` que esta spec cria. Ordem serial: CA09 inativa o Auxílio Gás antes do CA12 conferir o client.
 * Prints só com CAPTURE_EVIDENCE=1, em `e2e/reports/11726-…-acceptance/` (raiz do meta-repo), junto do JSON do CA12.
 */

const REPORT_DIR = path.resolve(
  __dirname,
  '..', '..', '..', '..',
  'e2e', 'reports', '11726-beneficios-nacionais-competencias-acceptance',
);
const SHOTS = path.join(REPORT_DIR, 'screenshots');
const API_BASE = process.env.E2E_API_BASE_URL ?? 'http://localhost:8000';

const uuid = (n: number): string => `00000000-0000-4000-8000-000011726${String(n).padStart(3, '0')}`;
const BPC = uuid(1);
const PE_DE_MEIA = uuid(3);
const TARIFA = uuid(4);
const AUXILIO_GAS = uuid(5);
const ENGANO = uuid(6);
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const DESCRIPTIVE = 'situação de risco social reconhecida em avaliação técnica';

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: 'serial' });

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== '1') return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

function money(value: number): string {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await dismissPlatformUpdates(page);
  await expect(page, 'sessão ativa (sem cair no login)').not.toHaveURL(/\/auth\/login/);
}

async function openList(page: Page): Promise<void> {
  await open(page, '/app/national-benefits');
  await expect(page.getByTestId(`nb-row-${BPC}`)).toBeVisible({ timeout: 15_000 });
}

async function choose(page: Page, trigger: Locator, option: string): Promise<void> {
  await trigger.click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function pickDate(page: Page, field: 'starts_on' | 'ends_on', iso: string): Promise<void> {
  await page.getByTestId('nb-competency-editor').locator(`button[id$="-${field}"]`).click();
  await page.locator('[aria-label="Ano"]').click();
  await page.getByRole('option', { name: iso.slice(0, 4), exact: true }).click();
  await page.locator('[aria-label="Mês"]').click();
  await page.getByRole('option', { name: MONTHS[Number(iso.slice(5, 7)) - 1], exact: true }).click();
  await page.locator(`[data-reka-calendar-cell-trigger][data-value="${iso}"]`).click();
}

/** Preenche a linha `ci` do grupo `gi` com um critério verificável (e os parâmetros numéricos/enum informados). */
async function verifiable(
  page: Page,
  gi: number,
  ci: number,
  label: string,
  params: Record<string, string> = {},
): Promise<Locator> {
  const group = page.getByTestId('nb-editor-group').nth(gi);
  if ((await group.getByTestId('nb-criterion-row').count()) <= ci) await group.getByTestId('nb-criterion-add').click();
  const row = group.getByTestId('nb-criterion-row').nth(ci);
  await choose(page, row.getByTestId('nb-criterion-select'), label);
  for (const [name, value] of Object.entries(params)) {
    const field = row.getByTestId(`nb-param-${name}`);
    if (name === 'mode' || name === 'network') await choose(page, field.getByRole('combobox'), value);
    else await field.locator('input').fill(value);
  }
  return row;
}

async function incomeQuarter(page: Page, gi: number, ci: number): Promise<void> {
  await verifiable(page, gi, ci, 'Renda familiar per capita', {
    mode: 'Fração do salário mínimo',
    numerator: '1',
    denominator: '4',
  });
}

async function benefitData(page: Page, name: string, nature: string, recipient: string): Promise<void> {
  await open(page, '/app/national-benefits/new');
  await expect(page.getByTestId('nb-form-page')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('nb-form-name').fill(name);
  await choose(page, page.getByTestId('nb-form-nature'), nature);
  await choose(page, page.getByTestId('nb-form-recipient'), recipient);
}

async function submitBenefit(page: Page): Promise<void> {
  await page.getByTestId('nb-form-submit').click();
  await expect(page).toHaveURL(/\/app\/national-benefits\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  await expect(page.getByTestId('nb-competency-history')).toBeVisible({ timeout: 15_000 });
}

async function statefulHeaders(page: Page, extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const cookies = await page.context().cookies();
  const xsrf = decodeURIComponent(cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '');
  expect(xsrf, 'XSRF-TOKEN da sessão').toBeTruthy();
  const origin = new URL(page.url()).origin;
  return {
    Accept: 'application/json',
    Origin: origin,
    Referer: `${origin}/app`,
    'X-Requested-With': 'XMLHttpRequest',
    'X-XSRF-TOKEN': xsrf,
    ...extra,
  };
}

test.describe('HU #11726 — Benefícios nacionais com competências (Painel Global)', () => {
  test('CA01 — cadastrar o BPC com dois grupos alternativos e renda em fração do salário mínimo', async ({ page }) => {
    await benefitData(page, 'E2E 11726 BPC', 'Acessado em outro órgão', 'Integrante');
    await pickDate(page, 'starts_on', '2026-01-01');
    await page.getByTestId('nb-responsible-agency').fill('INSS');
    await verifiable(page, 0, 0, 'Idade de integrante', { min_years: '65' });
    await incomeQuarter(page, 0, 1);
    await page.getByTestId('nb-group-add').click();
    await verifiable(page, 1, 0, 'Integrante com deficiência');
    await incomeQuarter(page, 1, 1);
    await expect(page.getByTestId('nb-editor-or')).toHaveCount(1);
    await shot(page, 'ca01-formulario-dois-grupos');
    await submitBenefit(page);

    const current = page.getByTestId('nb-competency-history').locator('[data-testid^="nb-competency-"]').filter({
      has: page.getByTestId('nb-competency-status').filter({ hasText: 'Vigente' }),
    }).first();
    await expect(current.getByTestId('nb-competency-status')).toHaveText('Vigente');
    await expect(current.getByTestId('nb-group-or')).toHaveCount(1);
    const reading = current.getByTestId('nb-criterion').filter({ hasText: 'hoje R$' });
    await expect(reading).toHaveCount(2);
    const text = (await reading.first().innerText()).replace(/\s+/g, ' ');
    const match = /até 1\/4 do salário mínimo — hoje R\$ ([\d.,]+) \(salário mínimo de R\$ ([\d.,]+)\)/.exec(text);
    expect(match, `leitura da renda: ${text}`).not.toBeNull();
    const wage = Number(match![2].replace(/\./g, '').replace(',', '.'));
    expect(match![1]).toBe(money(wage / 4));
    await shot(page, 'ca01-detalhe-vigente-com-ou');

    await openList(page);
    await page.getByTestId('nb-search').fill('E2E 11726 BPC');
    const row = page.locator('[data-testid^="nb-row-"]').filter({ hasText: 'E2E 11726 BPC' });
    await expect(row).toHaveCount(1, { timeout: 10_000 });
    await expect(row.getByTestId('nb-inactive-badge')).toHaveCount(0);
    await shot(page, 'ca01-lista-nacional-ativo');
  });

  test('CA02 — documento emitido: órgão emissor e validade, sem órgão responsável', async ({ page }) => {
    await benefitData(page, 'E2E 11726 Carteira', 'Documento emitido', 'Integrante');
    await pickDate(page, 'starts_on', '2026-01-01');
    await expect(page.getByTestId('nb-responsible-agency')).toHaveCount(0);
    await page.getByTestId('nb-issuing-agency').fill('Órgão emissor de teste');
    await page.getByTestId('nb-document-validity').fill('24');
    await verifiable(page, 0, 0, 'Idade de integrante', { min_years: '60' });
    await shot(page, 'ca02-formulario-documento-emitido');
    await submitBenefit(page);
    const history = page.getByTestId('nb-competency-history');
    await expect(history).toContainText('Órgão emissor de teste');
    await expect(history).toContainText('24 meses');
    await expect(history).not.toContainText('Órgão responsável');
    await shot(page, 'ca02-detalhe-validade-24-meses');
  });

  test('CA03 — a natureza oferece só "Acessado em outro órgão" e "Documento emitido"; a API recusa a municipal', async ({ page }) => {
    await open(page, '/app/national-benefits/new');
    await page.getByTestId('nb-form-nature').click();
    const options = page.getByTestId('nb-form-nature-options').getByRole('option');
    await expect(options).toHaveText(['Acessado em outro órgão', 'Documento emitido']);
    await shot(page, 'ca03-natureza-duas-opcoes');
    await page.keyboard.press('Escape');

    const res = await page.request.post(`${API_BASE}/api/national-benefits`, {
      headers: await statefulHeaders(page),
      data: { name: 'E2E 11726 Municipal', nature: 'granted_by_municipality', recipient: 'family' },
    });
    expect(res.status(), 'POST com natureza municipal').toBe(422);
    expect(Object.keys(((await res.json()) as { errors: Record<string, unknown> }).errors)).toContain('nature');
  });

  test('CA04 — Pé-de-Meia com Inscrição no CadÚnico e matrícula no ensino médio da rede pública', async ({ page }) => {
    await benefitData(page, 'E2E 11726 Pé-de-Meia', 'Acessado em outro órgão', 'Integrante');
    await pickDate(page, 'starts_on', '2026-01-01');
    await page.getByTestId('nb-responsible-agency').fill('Ministério da Educação');
    await verifiable(page, 0, 0, 'Inscrição no CadÚnico');
    const row = await verifiable(page, 0, 1, 'Matrícula escolar por etapa e rede', { network: 'Rede pública' });
    await row.getByTestId('nb-param-schooling_level_codes-4').check();
    await shot(page, 'ca04-formulario-cadunico-matricula');
    await submitBenefit(page);
    const history = page.getByTestId('nb-competency-history');
    await expect(history).toContainText('Inscrição no CadÚnico');
    await expect(history).toContainText('Matrícula escolar por etapa e rede');
    await shot(page, 'ca04-detalhe-cadunico-matricula');
  });

  test('CA05 — nova competência do BPC propõe encerrar a vigente em 30/06/2026', async ({ page }) => {
    await open(page, `/app/national-benefits/${BPC}`);
    await page.getByTestId('nb-competency-new').click();
    await expect(page.getByTestId('nb-competency-form-page')).toBeVisible({ timeout: 15_000 });
    await pickDate(page, 'starts_on', '2026-07-01');
    await page.getByTestId('nb-responsible-agency').fill('INSS');
    await verifiable(page, 0, 0, 'Idade de integrante', { min_years: '65' });
    await incomeQuarter(page, 0, 1);
    await page.getByTestId('nb-form-submit').click();

    const dialog = page.getByTestId('nb-confirm-close-dialog');
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('nb-confirm-close-message')).toContainText('01/01/2026');
    await expect(page.getByTestId('nb-confirm-close-message')).toContainText('30/06/2026');
    await shot(page, 'ca05-dialogo-encerrar-vigente');
    await page.getByTestId('nb-confirm-close-confirm').click();

    await expect(page).toHaveURL(new RegExp(`/app/national-benefits/${BPC}$`), { timeout: 15_000 });
    const history = page.getByTestId('nb-competency-history');
    await expect(history.getByTestId('nb-competency-status')).toHaveText(['Vigente', 'Encerrada']);
    await expect(history.getByTestId('nb-competency-period').nth(1)).toContainText('01/01/2026 a 30/06/2026');
    await expect(history.getByTestId('nb-competency-period').nth(0)).toContainText('01/07/2026');
    await shot(page, 'ca05-historico-encerrada-e-vigente');
  });

  test('CA06 — competência que cruza outra é recusada e nada é salvo', async ({ page }) => {
    await open(page, `/app/national-benefits/${TARIFA}`);
    await expect(page.getByTestId('nb-competency-history').getByTestId('nb-competency-status')).toHaveCount(2);
    await page.getByTestId('nb-competency-new').click();
    await expect(page.getByTestId('nb-competency-form-page')).toBeVisible({ timeout: 15_000 });
    await pickDate(page, 'starts_on', '2026-05-01');
    await page.getByTestId('nb-responsible-agency').fill('Distribuidora de energia');
    await verifiable(page, 0, 0, 'Inscrição no CadÚnico');
    await page.getByTestId('nb-form-submit').click();
    await expect(page.getByTestId('nb-overlap-alert')).toContainText('Já existe competência vigente nesse período', { timeout: 10_000 });
    await shot(page, 'ca06-sobreposicao-recusada');

    await open(page, `/app/national-benefits/${TARIFA}`);
    await expect(page.getByTestId('nb-competency-history').getByTestId('nb-competency-status')).toHaveCount(2);
  });

  test('CA07 — competência sem nenhum critério não é salva', async ({ page }) => {
    await open(page, `/app/national-benefits/${PE_DE_MEIA}`);
    await page.getByTestId('nb-competency-new').click();
    await expect(page.getByTestId('nb-competency-form-page')).toBeVisible({ timeout: 15_000 });
    await pickDate(page, 'starts_on', '2027-01-01');
    await page.getByTestId('nb-responsible-agency').fill('Ministério da Educação');
    await page.getByTestId('nb-form-submit').click();
    await expect(page.getByTestId('nb-criteria-required')).toContainText(
      'Informe ao menos um critério de elegibilidade, verificável ou descritivo.',
      { timeout: 10_000 },
    );
    await shot(page, 'ca07-sem-criterio-recusada');
    await open(page, `/app/national-benefits/${PE_DE_MEIA}`);
    await expect(page.getByTestId('nb-competency-history').getByTestId('nb-competency-status')).toHaveCount(1);
  });

  test('CA08 — critério descritivo é aceito e marcado "Sem verificação automática"', async ({ page }) => {
    await benefitData(page, 'E2E 11726 Descritivo', 'Acessado em outro órgão', 'Família');
    await pickDate(page, 'starts_on', '2026-01-01');
    await page.getByTestId('nb-responsible-agency').fill('Órgão de teste');
    const row = page.getByTestId('nb-editor-group').first().getByTestId('nb-criterion-row').first();
    await choose(page, row.getByTestId('nb-criterion-kind'), 'Descritivo (sem verificação automática)');
    await row.getByTestId('nb-criterion-description').fill(DESCRIPTIVE);
    await expect(row.getByTestId('nb-descriptive-note')).toBeVisible();
    await shot(page, 'ca08-formulario-criterio-descritivo');
    await submitBenefit(page);
    const criterion = page.getByTestId('nb-criterion').filter({ hasText: DESCRIPTIVE });
    await expect(criterion).toContainText('Sem verificação automática');
    await shot(page, 'ca08-detalhe-sem-verificacao-automatica');
  });

  test('CA09 — inativar o Auxílio Gás: continua na lista com o selo "Inativo"', async ({ page }) => {
    await openList(page);
    const row = page.getByTestId(`nb-row-${AUXILIO_GAS}`);
    await expect(row.getByTestId('nb-inactive-badge')).toHaveCount(0);
    await row.getByTestId('nb-actions-trigger').click();
    await page.getByTestId('nb-toggle-active').click();
    await expect(page.getByTestId('nb-toggle-dialog')).toBeVisible();
    await shot(page, 'ca09-dialogo-inativar');
    await page.getByTestId('nb-toggle-confirm').click();
    await expect(row.getByTestId('nb-inactive-badge')).toHaveText('Inativo', { timeout: 10_000 });
    await shot(page, 'ca09-lista-auxilio-gas-inativo');
  });

  test('CA10 — excluir o benefício cadastrado por engano: ele some da lista', async ({ page }) => {
    await openList(page);
    const row = page.getByTestId(`nb-row-${ENGANO}`);
    await expect(row).toBeVisible();
    await row.getByTestId('nb-actions-trigger').click();
    await page.getByTestId('nb-remove').click();
    await expect(page.getByTestId('nb-delete-dialog')).toBeVisible();
    await shot(page, 'ca10-dialogo-excluir');
    await page.getByTestId('nb-delete-confirm').click();
    await expect(row).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId(`nb-row-${BPC}`)).toBeVisible();
    await shot(page, 'ca10-lista-sem-o-beneficio');
  });

  test.describe('Operacional Global', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('CA11 — o Operacional Global só consulta: lista, detalhe e histórico sem ações; escrita ⇒ 403', async ({ page }) => {
      await page.goto('/auth/login');
      await page.locator('input#cpf').fill(process.env.E2E_ADMIN_OPERADOR_CPF ?? '');
      await page.locator('input#password').fill(process.env.E2E_ADMIN_OPERADOR_PASSWORD ?? '');
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(/\/app/);
      await dismissPlatformUpdates(page);

      await openList(page);
      await expect(page.getByTestId('nb-actions-trigger').first()).toBeVisible();
      await expect(page.getByTestId('nb-new')).toHaveCount(0);
      // o menu de ações da linha só oferece "Ver detalhe"
      await page.getByTestId('nb-actions-trigger').first().click();
      await expect(page.getByTestId('nb-view')).toBeVisible();
      for (const id of ['nb-toggle-active', 'nb-remove']) await expect(page.getByTestId(id)).toHaveCount(0);
      await page.keyboard.press('Escape');
      await shot(page, 'ca11-lista-somente-consulta');

      await open(page, `/app/national-benefits/${BPC}`);
      await expect(page.getByTestId('nb-competency-history').getByTestId('nb-competency-status').first()).toBeVisible({ timeout: 15_000 });
      for (const id of ['nb-edit', 'nb-toggle-active', 'nb-remove', 'nb-competency-new', 'nb-competency-edit', 'nb-competency-close', 'nb-competency-remove']) {
        await expect(page.getByTestId(id)).toHaveCount(0);
      }
      await shot(page, 'ca11-detalhe-somente-consulta');

      const headers = await statefulHeaders(page);
      const post = await page.request.post(`${API_BASE}/api/national-benefits`, { headers, data: { name: 'E2E 11726 Operador' } });
      const put = await page.request.put(`${API_BASE}/api/national-benefits/${BPC}`, { headers, data: { is_active: false } });
      const del = await page.request.delete(`${API_BASE}/api/national-benefits/${BPC}`, { headers });
      expect([post.status(), put.status(), del.status()], 'escritas do Operacional Global').toEqual([403, 403, 403]);
    });
  });

  test('CA12 — o Master do município consulta pela API do client e não altera', async ({ browser }) => {
    const cpf = process.env.E2E_CLIENT_MASTER_CPF ?? '';
    const password = process.env.E2E_CLIENT_MASTER_PASSWORD ?? '';
    expect(cpf && password, 'E2E_CLIENT_MASTER_CPF/PASSWORD no ambiente').toBeTruthy();
    const context = await browser.newContext({ baseURL: CLIENT_BASE_URL, storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    try {
      await loginAsTenantUser(page, cpf, password);
      const headers = await statefulHeaders(page, { 'X-Tenant-UUID': TENANT_UUID });

      const list = await page.request.get(`${API_BASE}/api/client/national-benefits?per_page=50`, { headers });
      expect(list.status(), 'GET client/national-benefits').toBe(200);
      type Item = { uuid: string; name: string; scope: string; is_active: boolean; has_current_competency: boolean; current_competency: { starts_on: string } | null };
      const body = (await list.json()) as { data: Item[] };
      const bpc = body.data.find((b) => b.uuid === BPC);
      expect(bpc?.scope).toBe('national');
      expect(bpc?.has_current_competency).toBe(true);
      expect(bpc?.current_competency?.starts_on).toBe('2026-07-01');
      expect(body.data.find((b) => b.uuid === AUXILIO_GAS)?.is_active, 'Auxílio Gás inativado no CA09').toBe(false);
      expect(body.data.some((b) => b.uuid === ENGANO), 'benefício excluído no CA10').toBe(false);

      const post = await page.request.post(`${API_BASE}/api/client/national-benefits`, { headers, data: { name: 'E2E 11726 Município' } });
      const put = await page.request.put(`${API_BASE}/api/client/national-benefits/${BPC}`, { headers, data: { is_active: false } });
      const del = await page.request.delete(`${API_BASE}/api/client/national-benefits/${BPC}`, { headers });
      const manager = await page.request.get(`${API_BASE}/api/national-benefits`, { headers });
      const writes = [post.status(), put.status(), del.status()];
      for (const status of writes) expect([404, 405], 'escrita no client').toContain(status);
      expect([401, 403], 'rota manager com a sessão do Master').toContain(manager.status());

      if (process.env.CAPTURE_EVIDENCE === '1') {
        await fs.promises.mkdir(REPORT_DIR, { recursive: true });
        const evidence = {
          request: 'GET /api/client/national-benefits (sessão do Master, X-Tenant-UUID do município E2E)',
          status: list.status(),
          benefits: body.data.map((b) => ({
            uuid: b.uuid,
            name: b.name,
            scope: b.scope,
            is_active: b.is_active,
            has_current_competency: b.has_current_competency,
            current_competency_starts_on: b.current_competency?.starts_on ?? null,
          })),
          writes: { 'POST client/national-benefits': post.status(), 'PUT client/national-benefits/{uuid}': put.status(), 'DELETE client/national-benefits/{uuid}': del.status() },
          manager_route_with_client_session: { 'GET national-benefits': manager.status() },
        };
        await fs.promises.writeFile(path.join(REPORT_DIR, 'ca12-client-api.json'), `${JSON.stringify(evidence, null, 2)}\n`);
      }
    } finally {
      await context.close();
    }
  });
});
