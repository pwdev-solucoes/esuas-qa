import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { dismissPlatformUpdates } from '../../helpers/platform-updates';
import { loginAsTenantUser, TENANT_UUID } from '../../fixtures/tenant-auth';

/**
 * HU #11725 — salário mínimo no Painel do TENANT (`client/`): só leitura, sem tela.
 * Spec MANUAL no project `chromium-tenant`, um único login do Master (`E2E_CLIENT_MASTER_CPF`/
 * `E2E_CLIENT_MASTER_PASSWORD`, variáveis inline). Nada é criado, alterado nem apagado.
 *
 * ## ⚠ CA10 é evidência de AUSÊNCIA
 * Legenda do dossiê: "a evidência é a ausência: o Painel do Tenant não tem tela de salário mínimo".
 *  1. o menu lateral não tem "Salário mínimo";
 *  2. `/app/minimum-wages` cai em "Página não encontrada";
 *  3. com a sessão do Master, `GET /api/minimum-wages/value-on` ⇒ 200 e `amount` igual ao `minimum_wage` de
 *     `client/dashboard/general-summary`.
 * Regressão do Dashboard: o Painel 1 mostra "Acima de Meio Salário Mínimo" começando em `amount / 2 + 0,01`
 * (rótulo "Acima de R$ <metade>") e o Painel 3 (Bolsa Família) carrega.
 * Massa: `E2EMinimumWage11725Seeder` (não muda o valor vigente hoje). Prints com CAPTURE_EVIDENCE=1.
 */

const MASTER_CPF = process.env.E2E_CLIENT_MASTER_CPF ?? '';
const MASTER_PASSWORD = process.env.E2E_CLIENT_MASTER_PASSWORD ?? '';
const API_BASE = process.env.E2E_API_BASE_URL ?? 'http://localhost:8000';
const SHOTS = path.resolve(
  __dirname,
  '..', '..', '..', '..',
  'e2e', 'reports', '11725-salario-minimo-vigencias-acceptance', 'screenshots',
);

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== '1') return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

function money(value: number): string {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

test.describe('HU #11725 — salário mínimo no Painel do Tenant (leitura) e regressão do Dashboard', () => {
  test.use({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR' });

  test('CA10 — sem tela no tenant, leitura compartilhada pela API e Dashboard com o valor vigente', async ({ page }) => {
    expect(MASTER_CPF && MASTER_PASSWORD, 'E2E_CLIENT_MASTER_CPF/PASSWORD no ambiente').toBeTruthy();
    await loginAsTenantUser(page, MASTER_CPF, MASTER_PASSWORD);
    await page.goto('/app');
    await page.waitForLoadState('networkidle');
    await dismissPlatformUpdates(page);

    // 1. Menu do Painel do Tenant sem "Salário mínimo".
    const sidebar = page.locator('aside').first();
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByText(/Salário mínimo/i)).toHaveCount(0);
    await expect(page.locator('a[href$="/app/minimum-wages"]')).toHaveCount(0);

    // 3. Leitura pela API com a sessão do Master (stateful: cookie Sanctum + XSRF).
    const cookies = await page.context().cookies();
    const xsrf = decodeURIComponent(cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '');
    expect(xsrf, 'XSRF-TOKEN da sessão do Master').toBeTruthy();
    const origin = new URL(page.url()).origin;
    const headers = {
      Accept: 'application/json',
      Origin: origin,
      Referer: `${origin}/app`,
      'X-Requested-With': 'XMLHttpRequest',
      'X-XSRF-TOKEN': xsrf,
      'X-Tenant-UUID': TENANT_UUID,
    };
    const valueOn = await page.request.get(`${API_BASE}/api/minimum-wages/value-on`, { headers });
    expect(valueOn.status(), 'GET value-on com a sessão do Master').toBe(200);
    const amount = Number(((await valueOn.json()) as { data: { amount: number | null } }).data.amount);
    expect(amount, 'valor vigente hoje').toBeGreaterThan(0);

    const summary = await page.request.get(`${API_BASE}/api/client/dashboard/general-summary`, { headers });
    expect(summary.status(), 'GET general-summary').toBe(200);
    const distribution = ((await summary.json()) as {
      data: {
        income_distribution: {
          reference: { minimum_wage: number; half_minimum_wage: number };
          bands: Array<{ key: string; min: number }>;
        };
      };
    }).data.income_distribution;
    expect(Number(distribution.reference.minimum_wage)).toBe(amount);
    expect(Number(distribution.reference.half_minimum_wage)).toBeCloseTo(amount / 2, 2);
    const above = distribution.bands.find((b) => b.key === 'above_half_minimum_wage');
    expect(Number(above?.min)).toBeCloseTo(amount / 2 + 0.01, 2);

    // Regressão: Painel 1 (Resumo geral) com a faixa a partir de meio salário.
    await page.getByTestId('tab-general-summary').click();
    const panel1 = page.getByTestId('general-summary-panel');
    await expect(panel1).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('general-summary-loading')).toHaveCount(0, { timeout: 15_000 });
    const band = page.getByTestId('income-band-above_half_minimum_wage');
    await expect(band).toContainText('Acima de Meio Salário Mínimo');
    await expect(band).toContainText(`Acima de R$ ${money(amount / 2)}`);
    await band.scrollIntoViewIfNeeded();
    await shot(page, 'ca10-menu-sem-salario-minimo-e-painel-1');

    // Regressão: Painel 3 (Bolsa Família) carrega.
    await page.getByTestId('tab-bolsa-familia').click();
    await expect(page.getByTestId('bolsa-familia-panel')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('bolsa-familia-loading')).toHaveCount(0, { timeout: 15_000 });
    await shot(page, 'dashboard-painel-3-bolsa-familia');

    // 2. Rota da tela do Painel Global não existe no tenant.
    await page.goto('/app/minimum-wages');
    await dismissPlatformUpdates(page);
    await expect(page.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
    await shot(page, 'ca10-rota-404');
  });
});
