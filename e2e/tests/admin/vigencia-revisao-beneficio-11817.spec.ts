import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../fixtures/auth';
import { dismissPlatformUpdates } from '../../helpers/platform-updates';

/**
 * HU #11817 — tipo de vigência e revisão da competência nacional no Painel Global (Benefícios › Benefícios nacionais).
 * Spec MANUAL no project `chromium`: o Administrador vem da sessão herdada (`.auth/super-admin.json`), nenhum login extra.
 * CA07 (competência anterior à HU = "Sem revisão periódica · aviso 60 dias antes"), CA04/CA05 (422 da API no campo),
 * "Editar revisão" com a competência em uso (RN07 — "Editar" continua indisponível) e CA01/CA05 (competência nova "Do
 * programa" até 31/12/2027, antecedência pré-preenchida com 60).
 * Massa: `E2EBenefitReviewSchedule11817Seeder` (reaplicar antes de cada rodada — ela também remove os nacionais
 * `E2E 11817 …` que esta spec cria). Prints só com CAPTURE_EVIDENCE=1, em
 * `e2e/reports/11817-vigencia-revisao-beneficio-acceptance/screenshots/` (raiz do meta-repo). Nenhum CPF ou senha aqui.
 */

const SHOTS = path.resolve(
  __dirname,
  '..', '..', '..', '..',
  'e2e', 'reports', '11817-vigencia-revisao-beneficio-acceptance', 'screenshots',
);
const uuid = (n: number): string => `00000000-0000-4000-8000-000011817${String(n).padStart(3, '0')}`;
const OLD_BENEFIT = uuid(101);
const NEW_NAME = 'E2E 11817 Programa emergencial (spec)';
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

test.use({ viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: 'serial' });

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== '1') return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await dismissPlatformUpdates(page);
  await expect(page, 'sessão ativa (sem cair no login)').not.toHaveURL(/\/auth\/login/);
}

async function choose(page: Page, trigger: Locator, option: string): Promise<void> {
  await trigger.click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function pickDate(page: Page, trigger: Locator, iso: string): Promise<void> {
  await trigger.click();
  await page.locator('[aria-label="Ano"]').click();
  await page.getByRole('option', { name: iso.slice(0, 4), exact: true }).click();
  await page.locator('[aria-label="Mês"]').click();
  await page.getByRole('option', { name: MONTHS[Number(iso.slice(5, 7)) - 1], exact: true }).click();
  await page.locator(`[data-reka-calendar-cell-trigger][data-value="${iso}"]`).click();
}

async function openOldBenefit(page: Page): Promise<void> {
  await open(page, `/app/national-benefits/${OLD_BENEFIT}`);
  await expect(page.getByTestId('nb-competency-history')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Benefício antigo E2E 11817').first()).toBeVisible();
}

async function openReviewDialog(page: Page): Promise<Locator> {
  await page.getByTestId('nb-competency-edit-review').click();
  const dialog = page.getByTestId('nb-review-dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe('HU #11817 — revisão da competência nacional (Painel Global)', () => {
  test('CA07 — competência anterior à HU aparece "Sem revisão periódica", com antecedência de 60 dias', async ({ page }) => {
    await openOldBenefit(page);
    await expect(page.getByTestId('nb-competency-review')).toHaveText('Revisão: Sem revisão periódica · aviso 60 dias antes');
    await shot(page, 'CA07-admin-competencia-antiga');
  });

  test('CA04/CA05 — "Da entrada" sem meses e antecedência 400 devolvem os erros da API no campo', async ({ page }) => {
    await openOldBenefit(page);
    const dialog = await openReviewDialog(page);
    await expect(dialog.getByTestId('nb-review-notice-days')).toHaveValue('60');
    await choose(page, dialog.getByTestId('nb-review-type'), 'Da entrada');
    await dialog.getByTestId('nb-review-notice-days').fill('400');
    const patch = page.waitForResponse((r) => r.url().includes('/review') && r.request().method() === 'PATCH');
    await dialog.getByTestId('nb-review-dialog-save').click();
    expect((await patch).status()).toBe(422);
    await expect(dialog.getByTestId('nb-review-interval-months-error')).toHaveText(
      'O número de meses é obrigatório para o tipo de vigência «Da entrada».',
    );
    await expect(dialog.getByTestId('nb-review-notice-days-error')).toContainText('entre 1 e 365');
    await shot(page, 'CA04-CA05-admin-erros-no-campo');
    await dialog.getByTestId('nb-review-dialog-cancel').click();
    await expect(page.getByTestId('nb-competency-review')).toHaveText('Revisão: Sem revisão periódica · aviso 60 dias antes');
  });

  test('RN07 — "Editar revisão" com a competência em uso: "Da entrada" a cada 24 meses, "Editar" segue indisponível', async ({ page }) => {
    await openOldBenefit(page);
    await expect(page.getByTestId('nb-competency-edit')).toHaveCount(0);
    const dialog = await openReviewDialog(page);
    await choose(page, dialog.getByTestId('nb-review-type'), 'Da entrada');
    await dialog.getByTestId('nb-review-interval-months').fill('24');
    await shot(page, 'RN07-admin-editar-revisao-dialogo');
    const patch = page.waitForResponse((r) => r.url().includes('/review') && r.request().method() === 'PATCH');
    await dialog.getByTestId('nb-review-dialog-save').click();
    expect((await patch).status()).toBe(200);
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('nb-competency-review')).toHaveText('Revisão: Da entrada · a cada 24 meses · aviso 60 dias antes');
    await expect(page.getByTestId('nb-competency-edit')).toHaveCount(0);
    await expect(page.getByTestId('nb-competency-edit-review')).toBeVisible();
    await shot(page, 'RN07-admin-editar-revisao');
  });

  test('CA01/CA05 — competência nova "Do programa" até 31/12/2027, com a antecedência pré-preenchida em 60', async ({ page }) => {
    await open(page, '/app/national-benefits/new');
    await expect(page.getByTestId('nb-form-page')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('nb-form-name').fill(NEW_NAME);
    await choose(page, page.getByTestId('nb-form-nature'), 'Acessado em outro órgão');
    await choose(page, page.getByTestId('nb-form-recipient'), 'Integrante');
    const editor = page.getByTestId('nb-competency-editor');
    await pickDate(page, editor.locator('button[id$="-starts_on"]'), '2026-01-01');
    await page.getByTestId('nb-responsible-agency').fill('MDS');
    const row = page.getByTestId('nb-editor-group').nth(0).getByTestId('nb-criterion-row').nth(0);
    await choose(page, row.getByTestId('nb-criterion-select'), 'Idade de integrante');
    await row.getByTestId('nb-param-min_years').locator('input').fill('18');

    const review = page.getByTestId('nb-review-fields');
    await expect(review.getByTestId('nb-review-notice-days')).toHaveValue('60');
    await choose(page, review.getByTestId('nb-review-type'), 'Do programa');
    await pickDate(page, review.locator('button[id$="-review-program_ends_on"]'), '2027-12-31');
    await expect(review.locator('button[id$="-review-program_ends_on"]')).toContainText('31/12/2027');
    await review.scrollIntoViewIfNeeded();
    await shot(page, 'CA01-CA05-admin-formulario-programa');

    await page.getByTestId('nb-form-submit').click();
    await expect(page).toHaveURL(/\/app\/national-benefits\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    await expect(page.getByTestId('nb-competency-history')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('nb-competency-review')).toHaveText('Revisão: Do programa · até 31/12/2027 · aviso 60 dias antes');
    await shot(page, 'CA01-admin-detalhe-programa');
  });
});
