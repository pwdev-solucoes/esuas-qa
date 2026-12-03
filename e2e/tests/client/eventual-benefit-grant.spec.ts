import { expect, test, type Locator, type Page } from '@playwright/test';
import { dismissPlatformUpdates } from '../../helpers/platform-updates';
import { captureEvidence } from '../../helpers/evidence';

/**
 * HU #11731 — MUDANÇA DE PROPÓSITO deste spec (antes: US-BENEF-02, registro da concessão de benefício eventual
 * na aba "Benefícios eventuais", fonte `family_eventual_benefits`, hoje histórico só de leitura).
 *
 * A concessão de benefício eventual passou a ser o desfecho de uma SOLICITAÇÃO de benefício municipal na seção
 * "Benefícios" do prontuário. Este spec reprova, sobre a tela nova, as garantias que o antigo provava:
 *
 *  1. concessão pontual registrada pela tela (Cesta básica, Bens de consumo, valor fixo da competência) —
 *     Concedida, sem início, fim previsto nem Renovar;
 *  2. os campos do TIPO do instrumento (bloco 12): o registro de nascimento aparece e é exigido no campo na
 *     concessão de um benefício do tipo `1` (Auxílio-natalidade) e não aparece na Cesta básica (tipo `4`);
 *  3. a mesma Cesta básica pode ser solicitada e concedida mais de uma vez no mesmo dia — nada bloqueia;
 *  4. data futura é recusada (o seletor não passa de hoje e a tela recusa no campo);
 *  5. cancelar exige motivo, a linha CONTINUA visível como Cancelada e não existe ação de excluir.
 *
 * Sessão: project `chromium-tenant`, storageState do técnico do CRAS Centro (`E2E_CLIENT_OPERADOR_*`) — nenhum
 * login aqui (`throttle:6,1`). Massa: `E2EBenefitGrants11731Seeder` (família …004, referenciada no CRAS Centro;
 * benefícios "Cesta básica E2E 11731" e "Auxílio-natalidade E2E 11731"); reaplicar antes da rodada — o seeder
 * remove as solicitações criadas aqui. Sem CPF, nome real ou texto sensível.
 */

const EVIDENCE_SLUG = 'us-benef-02-registrar-concessao';

const BASE = process.env.CLIENT_BASE_URL;
const id = (n: number) => `00000000-0000-4000-8000-000011731${String(n).padStart(3, '0')}`;
const FAMILY = id(4);
const UNIT_NAME = process.env.E2E_CLIENT_UNIT_NAME ?? 'E2E CRAS Centro';
const FOOD_BASKET = 'Cesta básica E2E 11731';
const BIRTH = 'Auxílio-natalidade E2E 11731';

test.use({ baseURL: BASE, locale: 'pt-BR', viewport: { width: 1440, height: 1000 } });
test.describe.configure({ mode: 'serial' });

/** Data no fuso LOCAL. */
function isoDaysFromToday(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const tid = (page: Page, testId: string): Locator => page.locator(`[data-testid="${testId}"]:visible`);

async function openBenefits(page: Page): Promise<void> {
  await page.goto(`/app/cadastros/familias/${FAMILY}?tab=beneficios`);
  await dismissPlatformUpdates(page);
  await expect(tid(page, 'benefit-request-register-action').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(700);
}

async function choose(page: Page, trigger: Locator, option: string | RegExp): Promise<void> {
  await trigger.click();
  await page.getByRole('option', { name: option }).first().click();
}

/** Abre o formulário de solicitação (data de hoje) e espera as opções. */
async function openRequestForm(page: Page): Promise<Locator> {
  const initial = page.waitForResponse((r) => r.url().includes('/benefit-requests/options'));
  await tid(page, 'benefit-request-register-action').first().click();
  const sheet = tid(page, 'benefit-request-form-sheet');
  await expect(sheet).toBeVisible();
  await initial;
  await page.waitForTimeout(1_500);
  return sheet;
}

/** Solicita o benefício hoje na unidade do técnico e devolve o uuid do 201. */
async function request(page: Page, benefit: string): Promise<string> {
  await openRequestForm(page);
  if (await tid(page, 'benefit-request-form-unit').count()) {
    await choose(page, tid(page, 'benefit-request-form-unit'), UNIT_NAME);
    await page.waitForTimeout(700);
  }
  await choose(page, tid(page, 'benefit-request-form-benefit'), new RegExp(benefit));
  const response = page.waitForResponse((r) => /\/benefit-requests$/.test(r.url()) && r.request().method() === 'POST');
  await tid(page, 'benefit-request-form-submit').click();
  const res = await response;
  expect(res.status(), 'registro da solicitação').toBe(201);
  await page.waitForTimeout(700);
  return ((await res.json()) as { data: { uuid: string } }).data.uuid;
}

async function grant(page: Page, uuid: string): Promise<void> {
  await tid(page, `benefit-request-action-grant-${uuid}`).click();
  await expect(tid(page, 'benefit-grant-sheet')).toBeVisible();
  const response = page.waitForResponse((r) => r.url().includes(`/${uuid}/grant`) && r.request().method() === 'POST');
  await tid(page, 'benefit-grant-submit').click();
  expect((await response).status()).toBeLessThan(300);
  await page.waitForTimeout(700);
}

test.describe('HU #11731 — benefício eventual pela concessão de benefício municipal (client)', () => {
  test('concessão pontual pela tela: Concedida com valor da competência, sem início, fim previsto nem Renovar', async ({
    page,
  }, testInfo) => {
    await openBenefits(page);
    const uuid = await request(page, FOOD_BASKET);
    await expect(tid(page, `benefit-request-status-${uuid}`)).toHaveText(/Em análise/);

    await tid(page, `benefit-request-action-grant-${uuid}`).click();
    await expect(tid(page, 'benefit-grant-sheet')).toBeVisible();
    await expect(tid(page, 'benefit-grant-amount-fixed')).toContainText('150,00');
    // Cesta básica (tipo 4): nenhum campo condicional do instrumento.
    await expect(tid(page, 'benefit-grant-birth')).toHaveCount(0);
    await expect(tid(page, 'benefit-grant-cpf')).toHaveCount(0);
    const response = page.waitForResponse((r) => r.url().includes(`/${uuid}/grant`) && r.request().method() === 'POST');
    await tid(page, 'benefit-grant-submit').click();
    expect((await response).status()).toBeLessThan(300);
    await page.waitForTimeout(700);

    await expect(tid(page, `benefit-request-status-${uuid}`)).toHaveText(/Concedida/);
    await expect(tid(page, `benefit-request-amount-${uuid}`)).toContainText('150,00');
    await expect(tid(page, `benefit-request-starts-on-${uuid}`)).toHaveCount(0);
    await expect(tid(page, `benefit-request-expected-end-${uuid}`)).toHaveCount(0);
    await expect(tid(page, `benefit-request-action-renew-${uuid}`)).toHaveCount(0);
    await tid(page, `benefit-request-${uuid}`).scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await captureEvidence(page, testInfo, EVIDENCE_SLUG, 'concessao-pontual');
  });

  test('campos do tipo do instrumento: o registro de nascimento aparece e é exigido no Auxílio-natalidade', async ({
    page,
  }, testInfo) => {
    await openBenefits(page);
    const uuid = await request(page, BIRTH);
    await tid(page, `benefit-request-action-grant-${uuid}`).click();
    await expect(tid(page, 'benefit-grant-sheet')).toBeVisible();
    await expect(tid(page, 'benefit-grant-birth')).toBeVisible();
    await expect(tid(page, 'benefit-grant-cpf')).toHaveCount(0);
    await tid(page, 'benefit-grant-submit').click();
    await expect(tid(page, 'benefit-grant-birth-field')).toContainText('Informe o número do registro de nascimento.');
    await expect(tid(page, 'benefit-grant-sheet'), 'nada foi gravado — o formulário continua aberto').toBeVisible();
    await page.waitForTimeout(700);
    await captureEvidence(page, testInfo, EVIDENCE_SLUG, 'registro-de-nascimento-exigido');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
    await expect(tid(page, `benefit-request-status-${uuid}`)).toHaveText(/Em análise/);
  });

  test('repetir a mesma Cesta básica no mesmo dia não é bloqueado', async ({ page }) => {
    await openBenefits(page);
    const first = await request(page, FOOD_BASKET);
    const second = await request(page, FOOD_BASKET);
    expect(second, 'o segundo pedido é um registro NOVO').not.toBe(first);
    await grant(page, first);
    await grant(page, second);
    await expect(tid(page, `benefit-request-status-${first}`)).toHaveText(/Concedida/);
    await expect(tid(page, `benefit-request-status-${second}`)).toHaveText(/Concedida/);
  });

  test('data futura é recusada', async ({ page }, testInfo) => {
    await openBenefits(page);
    const sheet = await openRequestForm(page);
    const date = tid(page, 'benefit-request-form-date');
    await expect(date).toHaveAttribute('max', isoDaysFromToday(0));
    await date.fill(isoDaysFromToday(1));
    await page.waitForTimeout(700);
    await tid(page, 'benefit-request-form-submit').click();
    await expect(sheet.getByText('A data da solicitação não pode ser futura.').first()).toBeVisible();
    await expect(sheet, 'nada foi gravado — o formulário continua aberto').toBeVisible();
    await captureEvidence(page, testInfo, EVIDENCE_SLUG, 'erro-data-futura');
    await page.keyboard.press('Escape');
  });

  test('cancelar exige motivo, mantém a linha como Cancelada, e não existe excluir', async ({ page }, testInfo) => {
    await openBenefits(page);
    const uuid = await request(page, FOOD_BASKET);
    const card = tid(page, `benefit-request-${uuid}`);
    await expect(card).toBeVisible();
    await expect(card.getByRole('button', { name: /excluir|remover|apagar/i })).toHaveCount(0);

    await tid(page, `benefit-request-action-cancel-${uuid}`).click();
    const dialog = tid(page, 'benefit-cancel-dialog');
    await expect(dialog).toBeVisible();
    await tid(page, 'benefit-cancel-confirm').click();
    await expect(tid(page, 'benefit-cancel-error')).toBeVisible();

    await tid(page, 'benefit-cancel-reason').fill('Registro lançado por engano — cancelamento do cenário E2E.');
    const response = page.waitForResponse((r) => r.url().includes(`/${uuid}/cancel`) && r.request().method() === 'POST');
    await tid(page, 'benefit-cancel-confirm').click();
    expect((await response).status()).toBeLessThan(300);
    await expect(dialog).toBeHidden();
    await page.waitForTimeout(700);

    await expect(card).toBeVisible();
    await expect(tid(page, `benefit-request-status-${uuid}`)).toHaveText(/Cancelada/);
    await expect(card.getByRole('button', { name: /excluir|remover|apagar/i })).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await captureEvidence(page, testInfo, EVIDENCE_SLUG, 'solicitacao-cancelada');
  });
});
