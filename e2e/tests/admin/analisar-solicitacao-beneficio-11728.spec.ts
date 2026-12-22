import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth';
import { CLIENT_BASE_URL, loginAsTenantUser, TENANT_UUID } from '../../fixtures/tenant-auth';
import { dismissPlatformUpdates } from '../../helpers/platform-updates';
import { openListFilters } from '../../helpers/list-filter-card';

/**
 * HU #11728 — análise da solicitação de benefício municipal no Painel Global (Benefícios › Solicitações de benefício
 * municipal e Benefícios municipais). Spec MANUAL no project `chromium`, no máximo 3 logins:
 *  - Administrador: sessão herdada (`.auth/super-admin.json`) — CA01, CA05, CA06, CA07, CA08, CA09;
 *  - Master do município E2E no client (segundo contexto, `E2E_CLIENT_MASTER_CPF`/`_PASSWORD`, `CLIENT_BASE_URL`) —
 *    cancela a …11728004 durante a análise (CA07);
 *  - Operacional Global (`E2E_ADMIN_OPERADOR_CPF`/`_PASSWORD`) — CA02, CA04 e o lado admin do CA03.
 * Massa: `E2EBenefitRequestReview11728Seeder` (UUIDs `…11728NNN`) — reaplique antes de cada rodada. Credenciais só do
 * ambiente; nenhum CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava um print por CA em
 * `e2e/reports/11728-analisar-solicitacao-beneficio-municipal-acceptance/screenshots/` (raiz do meta-repo).
 */

const SHOTS = path.resolve(
  __dirname,
  '..', '..', '..', '..',
  'e2e', 'reports', '11728-analisar-solicitacao-beneficio-municipal-acceptance', 'screenshots',
);

const uuid = (n: number): string => `00000000-0000-4000-8000-000011728${String(n).padStart(3, '0')}`;
const MORADIA = uuid(1);
const BPC = uuid(2);
const TARIFA = uuid(3);
const NATALIDADE = uuid(4);
const FUNERAL = uuid(6);
const ALUGUEL_B = uuid(11);
const MORADIA_BENEFIT = uuid(51);
const FUNERAL_BENEFIT = uuid(56);
const PASSE_LIVRE_BENEFIT = uuid(12);
const TENANT_B = '00000000-0000-4000-8000-0000000010b1';
const REASON = 'Já existe benefício nacional equivalente';

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: 'serial' });

/**
 * O layout do admin rola num contêiner interno (o `fullPage` não o expande): com `focus`, rola até a parte da tela que
 * prova o CA antes do print.
 */
async function shot(page: Page, name: string, focus?: Locator): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== '1') return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  if (focus) await focus.scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await dismissPlatformUpdates(page);
  await expect(page, 'sessão ativa (sem cair no login)').not.toHaveURL(/\/auth\/login/);
}

async function openRequest(page: Page, id: string): Promise<void> {
  await open(page, `/app/benefit-requests/${id}`);
  await expect(page.getByTestId('benefit-request-section-request')).toBeVisible({ timeout: 15_000 });
}

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

test.describe('HU #11728 — análise da solicitação de benefício municipal (Painel Global)', () => {
  test('CA01 — fila de todos os municípios com filtros; aprovar após confirmação; benefício na consulta', async ({ page }) => {
    await open(page, '/app/benefit-requests');
    const table = page.getByTestId('benefit-requests-table');
    await expect(table.getByTestId(`benefit-request-row-${MORADIA}`)).toBeVisible({ timeout: 15_000 });
    await expect(table.getByTestId(`benefit-request-row-${ALUGUEL_B}`)).toBeVisible();
    await openListFilters(page);
    await expect(page.getByTestId('benefit-requests-filter-status')).toContainText('Aguardando análise');
    await shot(page, 'CA01-fila-aguardando-dois-municipios');

    await page.getByTestId('benefit-requests-filter-tenant').getByTestId('geo-layer-tenant-combobox').click();
    await page.getByTestId('geo-layer-tenant-search').fill('Nome Longo');
    await page.getByTestId(`geo-layer-tenant-option-${TENANT_B}`).click();
    await expect(table.getByTestId(`benefit-request-row-${MORADIA}`)).toHaveCount(0, { timeout: 10_000 });
    await expect(table.getByTestId(`benefit-request-row-${ALUGUEL_B}`)).toBeVisible();
    await shot(page, 'CA01-fila-filtro-municipio-b');

    await openRequest(page, MORADIA);
    await expect(page.getByTestId('benefit-request-status')).toHaveText('Aguardando análise');
    // A leitura da competência reaproveita o histórico da #11726: vigência e critérios (o valor não aparece — achado).
    await expect(page.getByTestId('benefit-request-section-competency')).toContainText('01/01/2027');
    await expect(page.getByTestId('benefit-request-section-competency')).toContainText('Residência no município');
    await page.getByTestId('benefit-request-approve').click();
    await expect(page.getByTestId('benefit-request-approve-dialog')).toBeVisible();
    await shot(page, 'CA01-confirmar-aprovacao');
    await page.getByTestId('benefit-request-confirm-approve').click();
    await expect(page.getByTestId('benefit-request-status')).toHaveText('Aprovada', { timeout: 10_000 });
    await expect(page.getByTestId('benefit-request-reviewed-by')).not.toHaveText(/^\s*—?\s*$/);
    await expect(page.getByTestId('benefit-request-approve')).toHaveCount(0);
    await shot(page, 'CA01-aprovada-com-analista-e-data');

    await open(page, '/app/municipal-benefits');
    await expect(page.getByTestId(`municipal-benefit-row-${MORADIA_BENEFIT}`)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId(`municipal-benefit-row-${MORADIA_BENEFIT}`)).toContainText('Auxílio-moradia E2E');
    await shot(page, 'CA01-consulta-municipais-aprovados');
  });

  test('CA05 — detalhe somente leitura: benefício e competência sem nenhum campo editável', async ({ page }) => {
    await openRequest(page, BPC);
    await expect(page.getByTestId('benefit-request-section-benefit')).toContainText('BPC municipal E2E');
    await expect(page.getByTestId('benefit-request-section-competency')).toBeVisible();
    const editable = page
      .locator('[data-testid^="benefit-request-section-"], [data-testid="benefit-request-similar"]')
      .locator('input, textarea, select, [contenteditable="true"]');
    await expect(editable).toHaveCount(0);
    await shot(page, 'CA05-detalhe-somente-leitura', page.getByTestId('benefit-request-section-competency'));
  });

  test('CA06 — solicitação já aprovada não tem Aprovar nem Recusar', async ({ page }) => {
    await openRequest(page, FUNERAL);
    await expect(page.getByTestId('benefit-request-status')).toHaveText('Aprovada');
    await expect(page.getByTestId('benefit-request-approve')).toHaveCount(0);
    await expect(page.getByTestId('benefit-request-reject')).toHaveCount(0);
    await shot(page, 'CA06-aprovada-sem-acoes');
  });

  test('CA08 — "Tarifa Social" mostra o nacional de nome parecido', async ({ page }) => {
    await openRequest(page, TARIFA);
    await expect(page.getByTestId('benefit-request-similar')).toContainText('Tarifa Social de Energia Elétrica', { timeout: 10_000 });
    await shot(page, 'CA08-nome-parecido-nacional', page.getByTestId('benefit-request-similar'));
  });

  test('CA07 — o município cancela durante a análise; aprovar é recusado e as ações somem', async ({ page, browser }) => {
    await openRequest(page, NATALIDADE);
    await expect(page.getByTestId('benefit-request-approve')).toBeVisible();

    const context = await browser.newContext({ baseURL: CLIENT_BASE_URL, viewport: { width: 1440, height: 900 } });
    try {
      const client = await context.newPage();
      await client.goto('/auth/login');
      await loginAsTenantUser(client, credential('E2E_CLIENT_MASTER_CPF'), credential('E2E_CLIENT_MASTER_PASSWORD'), {
        tenantUuid: TENANT_UUID,
      });
      await dismissPlatformUpdates(client);
      await client.goto(`/app/cadastros/beneficios/solicitacoes/${NATALIDADE}`);
      await dismissPlatformUpdates(client);
      await client.getByTestId('benefit-request-cancel').click();
      await client.getByTestId('cancel-benefit-request-confirm').click();
      await expect(client.getByTestId('benefit-request-status').first()).toHaveText(/Cancelada/, { timeout: 10_000 });
      await shot(client, 'CA07-municipio-cancelou');
    } finally {
      await context.close();
    }

    await page.getByTestId('benefit-request-approve').click();
    await page.getByTestId('benefit-request-confirm-approve').click();
    await expect(page.getByText('cancelada pelo município').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('benefit-request-approve')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId('benefit-request-status')).toHaveText('Cancelada');
    await shot(page, 'CA07-aprovacao-recusada-cancelada');
  });

  test('CA09 — consulta dos municipais aprovados de vários municípios, com competências e sem família (ausência)', async ({ page }) => {
    await open(page, '/app/municipal-benefits');
    const funeral = page.getByTestId(`municipal-benefit-row-${FUNERAL_BENEFIT}`);
    const passe = page.getByTestId(`municipal-benefit-row-${PASSE_LIVRE_BENEFIT}`);
    await expect(funeral).toBeVisible({ timeout: 15_000 });
    // HU #11817: a massa de outras HUs passou de 25 municipais aprovados (1 página); o Passe livre é achado pela busca.
    if (!(await passe.isVisible())) {
      await page.getByTestId('municipal-benefits-search').fill('Passe livre municipal E2E');
    }
    await expect(passe).toBeVisible({ timeout: 15_000 });
    await expect(passe).toContainText('E2E Nome Longo');
    // A evidência é a ausência: nenhuma ação, nenhuma concessão, nenhum link para prontuário/família.
    await expect(page.getByTestId('municipal-benefits-table').locator('button:not([aria-label]), a[href*="famil"], a[href*="prontuario"]')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(/concess/i);
    await shot(page, 'CA09-consulta-varios-municipios');

    await open(page, `/app/municipal-benefits/${FUNERAL_BENEFIT}`);
    await expect(page.getByTestId('municipal-benefit-header')).toContainText('Auxílio funeral E2E', { timeout: 15_000 });
    await expect(page.locator('main')).toContainText('01/01/2027');
    await expect(page.locator('main')).not.toContainText(/concess|prontuário/i);
    await expect(page.locator('a[href*="/families"], a[href*="prontuario"]')).toHaveCount(0);
    await shot(page, 'CA09-detalhe-competencias-sem-familia', page.locator('main').getByText('01/01/2027').first());
  });

  test.describe('Operacional Global', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('CA02, CA04 e CA03 — o Operacional Global analisa: motivo obrigatório e recusa com motivo', async ({ page }) => {
      await page.goto('/auth/login');
      await page.locator('input#cpf').fill(credential('E2E_ADMIN_OPERADOR_CPF'));
      await page.locator('input#password').fill(credential('E2E_ADMIN_OPERADOR_PASSWORD'));
      await page.locator('button[type="submit"]').click();
      await page.waitForURL(/\/app/);
      await dismissPlatformUpdates(page);

      // CA02 — tem Aprovar e Recusar.
      await openRequest(page, BPC);
      await expect(page.getByTestId('benefit-request-approve')).toBeVisible();
      await expect(page.getByTestId('benefit-request-reject')).toBeVisible();
      await shot(page, 'CA02-operacional-com-acoes');

      // CA04 — sem motivo e só com espaços: bloqueado.
      await page.getByTestId('benefit-request-reject').click();
      await expect(page.getByTestId('benefit-request-reject-dialog')).toBeVisible();
      await page.getByTestId('benefit-request-confirm-reject').click();
      await expect(page.getByTestId('benefit-request-reject-reason-error')).toContainText('Informe o motivo da recusa');
      await page.getByTestId('benefit-request-reject-reason').fill('    ');
      await page.getByTestId('benefit-request-confirm-reject').click();
      await expect(page.getByTestId('benefit-request-reject-reason-error')).toContainText('Informe o motivo da recusa');
      await shot(page, 'CA04-motivo-obrigatorio');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('benefit-request-status')).toHaveText('Aguardando análise');

      // CA03 — recusa com motivo.
      await page.getByTestId('benefit-request-reject').click();
      await page.getByTestId('benefit-request-reject-reason').fill(REASON);
      await page.getByTestId('benefit-request-confirm-reject').click();
      await expect(page.getByTestId('benefit-request-status')).toHaveText('Recusada', { timeout: 10_000 });
      await expect(page.getByTestId('benefit-request-rejection-reason')).toContainText(REASON);
      await expect(page.getByTestId('benefit-request-reject')).toHaveCount(0);
      await shot(page, 'CA03-recusada-com-motivo-admin');
    });
  });
});
