import fs from "node:fs";
import path from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11819 — avisos de revisão do benefício no prontuário (CA01–CA10). Spec MANUAL no project `chromium-tenant`,
 * UMA sessão do Master (`throttle:6,1` do login). O CA11 (sensível) fica em `avisos-revisao-beneficio-sensivel-11819.spec.ts`.
 *
 * Massa: `E2EBenefitReviewWarnings11819Seeder` (datas relativas a hoje; REAPLICAR antes de cada rodada: o CA05/CA07/CA08
 * gravam revisões, o CA09 renova e o CA06 encerra a concessão da Souza, o CA07 grava um retrato de renda na Lima).
 * Credenciais só por variável de ambiente; nenhum CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava os prints
 * em `e2e/reports/11819-avisos-revisao-beneficio-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11819-avisos-revisao-beneficio-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011819${String(n).padStart(3, "0")}`;
const [SANTOS, SANTOS_B, SOUZA, RAMOS, LIMA, COSTA, NEVES] = [1, 2, 3, 4, 5, 6, 7].map(id);
const SOUZA_GRANT = id(201);
const UNIT_NAME = "E2E CRAS Revisão 11819";

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
test.describe.configure({ mode: "serial" });

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

function today(): Date {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
function addMonthsNoOverflow(d: Date, n: number): Date {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last));
}
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const br = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

let page: Page;

async function shot(name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

const tid = (testId: string): Locator => page.locator(`[data-testid="${testId}"]:visible`);
const badge = (): Locator => page.locator('[data-testid="cover-benefit-reviews"]');
const panel = (): Locator => page.locator('[data-testid="benefit-review-panel"]:visible');
const panelItem = (type: string): Locator => panel().locator(`[data-testid="benefit-review-panel-item"][data-type="${type}"]`);
const dialog = (): Locator => page.locator('[data-testid="benefit-review-dialog"]');

/** Abre o prontuário na seção e espera os avisos carregarem (um request por abertura). */
async function open(family: string, tab?: string): Promise<void> {
  const warnings = page.waitForResponse(
    (r) => r.url().includes(`/families/${family}/benefit-reviews/warnings`) && r.request().method() === "GET",
  );
  await page.goto(`/app/cadastros/familias/${family}${tab ? `?tab=${tab}` : ""}`);
  await dismissPlatformUpdates(page);
  expect((await warnings).status()).toBe(200);
  await expect(page.locator('[data-testid="family-record-cover"]')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1_000);
}

async function focus(locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  await locator.evaluate((el) => el.scrollIntoView({ block: "center" }));
}

const externalCard = (name: string): Locator =>
  page.locator('[data-testid="external-benefit-card"]:visible').filter({ hasText: name });

/** Abre o diálogo pelo painel e escolhe a unidade da massa. */
async function openDialog(type: string): Promise<void> {
  await panelItem(type).locator('[data-testid="benefit-review-panel-register"]').click();
  await expect(dialog()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(800);
  await dialog().locator('[data-testid="benefit-review-unit"]').click();
  await page.getByRole("option", { name: UNIT_NAME }).click();
}

async function submitDialog(): Promise<void> {
  const response = page.waitForResponse(
    (r) => /\/benefit-reviews$/.test(r.url()) && r.request().method() === "POST",
  );
  await dialog().locator('[data-testid="benefit-review-submit"]').click();
  expect((await response).status()).toBe(201);
  await expect(dialog()).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(1_500);
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
  await page.goto("/auth/login");
  await loginAsTenantUser(page, credential("E2E_CLIENT_MASTER_CPF"), credential("E2E_CLIENT_MASTER_PASSWORD"), {
    tenantUuid: TENANT_UUID,
  });
  await dismissPlatformUpdates(page);
});

test.afterAll(async () => {
  await page?.close();
});

test.describe("HU #11819 — avisos de revisão do benefício no prontuário (Master)", () => {
  test.skip(!BASE, "Defina CLIENT_BASE_URL no ambiente do E2E.");

  test("CA01 — revisão próxima do BPC: selo no topo e painel com o texto e a data", async () => {
    await open(SANTOS);
    await expect(badge()).toHaveText(/Benefícios a revisar: 1/);
    await shot("CA01-selo-topo");

    await badge().click();
    await expect(page).toHaveURL(/tab=beneficios/);
    await expect(panel()).toBeVisible({ timeout: 10_000 });
    const message = panelItem("external_benefit").locator('[data-testid="benefit-review-panel-message"]');
    await expect(message).toContainText("Revisar se a família ainda atende aos critérios de BPC E2E 11819 — revisão em ");
    await expect(panelItem("external_benefit").locator('[data-testid="benefit-review-panel-reason"]')).toHaveAttribute(
      "data-code",
      "review_due_soon",
    );
    await focus(panel());
    await shot("CA01-painel");
  });

  test('CA05 — registrar "Mantém": o aviso sai e a próxima revisão passa a hoje + 24 meses', async () => {
    await open(SANTOS, "ingresso");
    const card = externalCard("BPC E2E 11819");
    await expect(card.locator('[data-testid="benefit-review-warning"]')).toBeVisible();
    await focus(card);
    await shot("CA05-antes");

    await open(SANTOS, "beneficios");
    await openDialog("external_benefit");
    await dialog().locator('[data-testid="benefit-review-result-keep"]').check();
    await dialog().locator('[data-testid="benefit-review-notes"]').fill("Conferido no atendimento.");
    await shot("CA05-dialogo");
    await submitDialog();
    await expect(badge()).toHaveCount(0);
    await expect(panel()).toHaveCount(0);

    await open(SANTOS, "ingresso");
    const after = externalCard("BPC E2E 11819");
    await expect(after.locator('[data-testid="benefit-review-warning"]')).toHaveCount(0);
    await expect(after.locator('[data-testid="external-benefit-review"]')).toContainText(br(addMonthsNoOverflow(today(), 24)));
    await focus(after);
    await shot("CA05-depois");
  });

  test("CA02 — revisão fora da antecedência: o BPC da Santos-B não mostra aviso nem selo", async () => {
    await open(SANTOS_B, "ingresso");
    const card = externalCard("BPC E2E 11819");
    await expect(card).toBeVisible();
    await expect(card.locator('[data-testid="external-benefit-review"]')).toBeVisible();
    await expect(card.locator('[data-testid="benefit-review-warning"]')).toHaveCount(0);
    await expect(badge()).toHaveCount(0);
    await focus(card);
    await shot("CA02-sem-aviso");
  });

  test("CA03 — regra mudou: competência nova do auxílio-moradia há 10 dias (e revisão vencida)", async () => {
    await open(SOUZA, "beneficios");
    const item = panelItem("benefit_request");
    await expect(item).toContainText(`a regra do benefício mudou em ${br(addDays(today(), -10))}`);
    await expect(item).toContainText(`revisão vencida em ${br(addDays(today(), -5))}`);
    await expect(badge()).toHaveText(/Benefícios a revisar: 1/);
    await focus(panel());
    await shot("CA03-regra-mudou");
  });

  test("CA09 — com o aviso de revisão vencida, a renovação é aceita normalmente", async () => {
    await expect(panelItem("benefit_request")).toContainText("revisão vencida em");
    await tid(`benefit-request-action-renew-${SOUZA_GRANT}`).click();
    await expect(tid("benefit-renew-dialog")).toBeVisible();
    const response = page.waitForResponse((r) => r.url().includes(`/${SOUZA_GRANT}/renewals`) && r.request().method() === "POST");
    await tid("benefit-renew-confirm").click();
    expect((await response).status()).toBe(201);
    await page.waitForTimeout(1_500);
    await expect(tid(`benefit-request-renewals-count-${SOUZA_GRANT}`)).toBeVisible();
    // O aviso continua (informativo); nada foi bloqueado.
    await expect(panelItem("benefit_request")).toContainText("revisão vencida em");
    await focus(tid(`benefit-request-renewals-count-${SOUZA_GRANT}`));
    await shot("CA09-renovacao-aceita");
  });

  test('CA06 — registrar "Encerra" com motivo: a concessão fica encerrada antecipadamente', async () => {
    await open(SOUZA, "beneficios");
    await openDialog("benefit_request");
    await dialog().locator('[data-testid="benefit-review-result-close"]').check();
    await expect(dialog().locator('[data-testid="benefit-review-ended-on"]')).toHaveValue(iso(today()));
    await dialog().locator('[data-testid="benefit-review-end-reason"]').click();
    await page.getByRole("option", { name: "Mudança de município" }).click();
    await shot("CA06-dialogo");
    await submitDialog();

    const ended = tid(`benefit-request-ended-${SOUZA_GRANT}`);
    await expect(ended).toContainText(br(today()));
    await expect(ended).toContainText("Mudança de município");
    await expect(panel()).toHaveCount(0);
    await expect(badge()).toHaveCount(0);
    await focus(ended);
    await shot("CA06-concessao-encerrada");
  });

  test("CA04 — não atende mais ao critério de renda, com o valor considerado, sem encerrar nada", async () => {
    await open(RAMOS, "beneficios");
    const item = panelItem("benefit_request");
    await expect(item).toContainText("não atende mais ao critério de renda");
    await expect(item).toContainText("5.000,00");
    await expect(item.locator('[data-testid="benefit-review-panel-reason"]')).toHaveAttribute("data-code", "criteria_not_met");
    // Nenhum registro encerrado: a concessão segue em andamento, sem data de encerramento.
    await expect(tid(`benefit-request-ended-${id(202)}`)).toHaveCount(0);
    await focus(panel());
    await shot("CA04-criterio-renda");
  });

  test('CA07 — "Mantém" apaga o motivo; a renda corrigida depois faz o aviso voltar', async () => {
    // Estado da massa: "Mantém" de quando a Lima atendia e renda hoje acima do critério ⇒ o motivo voltou.
    await open(LIMA, "beneficios");
    const item = panelItem("benefit_request");
    await expect(item).toContainText("não atende mais ao critério de renda");
    await expect(item).toContainText("5.000,00");
    await expect(item.locator('[data-testid="benefit-review-panel-last-review"]')).toBeVisible();
    await focus(panel());
    await shot("CA07-motivo-voltou");

    await openDialog("benefit_request");
    await dialog().locator('[data-testid="benefit-review-result-keep"]').check();
    await submitDialog();
    await expect(panel()).toHaveCount(0);
    await expect(badge()).toHaveCount(0);
    await shot("CA07-antes");

    // Fato novo: renda declarada corrigida para R$ 900,00 (ainda acima de R$ 600,00).
    await page.goto(`/app/cadastros/familias/${LIMA}?tab=trabalho-renda`);
    await dismissPlatformUpdates(page);
    const workBlock = page.locator('[data-testid="work-income-block"]:visible');
    await expect(workBlock).toBeVisible({ timeout: 15_000 });
    await workBlock.locator('[data-testid^="snapshot-alter-"]').first().click();
    await page.getByTestId("snapshot-kind-update").click();
    await expect(page.getByTestId("work-income-family-fields")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("work-income-declared_total_income").fill("900");
    await page.getByTestId("work-income-declared_per_capita_income").fill("900");
    await page.getByTestId("diagnosis-snapshot-unit-select").click();
    await page.getByRole("option", { name: UNIT_NAME }).click();
    await page.getByTestId("diagnosis-snapshot-submit").click();
    await expect(workBlock.getByTestId("snapshot-series")).toContainText("R$ 900,00", { timeout: 15_000 });

    await open(LIMA, "beneficios");
    const back = panelItem("benefit_request");
    await expect(back).toContainText("não atende mais ao critério de renda");
    await expect(back).toContainText("900,00");
    await expect(badge()).toHaveText(/Benefícios a revisar: 1/);
    await focus(panel());
    await shot("CA07-depois");
  });

  test("CA08 — Bolsa Família: aviso com a data e a origem; a revisão grava a nova data de vencimento", async () => {
    await open(COSTA, "beneficios");
    const item = panelItem("pbf");
    await expect(item).toContainText("Revisar se a família ainda atende aos critérios de Bolsa Família");
    await expect(item).toContainText(`revisão do Bolsa Família em ${br(addDays(today(), 50))} (data informada)`);
    await focus(panel());
    await shot("CA08-aviso");

    await openDialog("pbf");
    await expect(dialog().locator('[data-testid="benefit-review-result-close"]')).toHaveCount(0);
    await expect(dialog().locator('[data-testid="benefit-review-result-keep"]')).toBeChecked();
    const next = addMonthsNoOverflow(today(), 12);
    await dialog().locator('[data-testid="benefit-review-next-due"]').fill(iso(next));
    await shot("CA08-dialogo");
    await submitDialog();
    await expect(panel()).toHaveCount(0);

    await open(COSTA, "ingresso");
    await expect(page.locator("body")).toContainText(br(next));
    await expect(page.locator('[data-testid="benefit-review-warning"]:visible')).toHaveCount(0);
    await focus(page.getByText(br(next)).first());
    await shot("CA08-nova-data");
  });

  test("CA10 — três benefícios sem revisão e sem acompanhamento: nenhum aviso", async () => {
    await open(NEVES, "ingresso");
    await expect(page.locator('[data-testid="external-benefit-card"]:visible')).toHaveCount(3);
    await expect(page.locator('[data-testid="benefit-review-warning"]')).toHaveCount(0);
    await expect(badge()).toHaveCount(0);
    await focus(page.locator('[data-testid="external-benefit-card"]:visible').first());
    await shot("CA10-sem-aviso-ingresso");

    await open(NEVES, "beneficios");
    await expect(panel()).toHaveCount(0);
    await shot("CA10-sem-painel");
  });
});
