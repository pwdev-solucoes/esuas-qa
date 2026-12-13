import fs from "node:fs";
import path from "node:path";
import { expect, type APIResponse, type Locator, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11817 — tipo de vigência e revisão de cada benefício no client (catálogo do município e prontuário) e vencimento da
 * revisão do Bolsa Família. Spec MANUAL no project `chromium-tenant`, 1 login do Master (`E2E_CLIENT_MASTER_CPF`/
 * `_PASSWORD`). CA01–CA06 e CA08–CA11 (o CA07 é do Painel Global — spec `tests/admin/vigencia-revisao-beneficio-11817`).
 * Massa: `E2EBenefitReviewSchedule11817Seeder` (reaplicar antes de cada rodada: ela repõe a revisão das competências e
 * apaga as datas de vencimento do PBF). Nenhum CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava prints e os
 * JSON do CA10/CA11 em `e2e/reports/11817-vigencia-revisao-beneficio-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:8000";
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11817-vigencia-revisao-beneficio-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011817${String(n).padStart(3, "0")}`;
const F = { santos: 1, programa: 2, anual: 3, lima: 5, costa: 6, semPbf: 7 } as const;
const B = { programa: 11, bpc: 12, anual: 14, novo: 15, moradia: 201 } as const;

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
test.describe.configure({ mode: "serial" });

let page: Page;

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

/** CA02: próximo 1º de março a partir de hoje (inclusive). */
function nextMarchFirst(): string {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const year = today > new Date(today.getFullYear(), 2, 1) ? today.getFullYear() + 1 : today.getFullYear();
  return `01/03/${year}`;
}

async function shot(name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function saveJson(name: string, status: number, body: unknown): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await fs.promises.writeFile(path.join(SHOTS, `${name}.json`), `${JSON.stringify({ status, body }, null, 2)}\n`);
}

async function api(method: "GET" | "POST" | "PATCH", url: string, data?: unknown): Promise<APIResponse> {
  const cookies = await page.context().cookies();
  const xsrf = decodeURIComponent(cookies.find((c) => c.name === "XSRF-TOKEN")?.value ?? "");
  return page.context().request.fetch(`${API_BASE}/api/client${url}`, {
    method,
    data,
    headers: {
      Accept: "application/json",
      Origin: BASE!,
      Referer: `${BASE}/app`,
      "X-Requested-With": "XMLHttpRequest",
      "X-Tenant-UUID": TENANT_UUID,
      "X-XSRF-TOKEN": xsrf,
    },
  });
}

const tid = (testId: string): Locator => page.locator(`[data-testid="${testId}"]:visible`);

async function openCatalog(benefit: number): Promise<void> {
  await page.goto(`/app/cadastros/beneficios/${id(benefit)}`);
  await dismissPlatformUpdates(page);
  await expect(page.getByTestId("benefit-competencies")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500);
}

async function openFamily(family: number, tab: "ingresso" | "beneficios"): Promise<void> {
  await page.goto(`/app/cadastros/familias/${id(family)}?tab=${tab}`);
  await dismissPlatformUpdates(page);
  const anchor = tab === "ingresso" ? "external-benefits-block" : "benefit-request-register-action";
  await expect(tid(anchor).first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(700);
}

const externalCard = (name: string): Locator => tid("external-benefit-card").filter({ hasText: name });

async function saveReview(status: number): Promise<void> {
  const patch = page.waitForResponse((r) => r.url().includes("/review") && r.request().method() === "PATCH");
  await page.getByTestId("edit-review-save").click();
  expect((await patch).status()).toBe(status);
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

test.describe("HU #11817 — revisão de benefícios no catálogo e no prontuário (Master)", () => {
  test("CA01 — registro do programa emergencial mostra a próxima revisão em 31/12/2027", async () => {
    await openFamily(F.programa, "ingresso");
    const card = externalCard("Programa emergencial E2E 11817");
    await expect(card.getByTestId("benefit-review-line")).toContainText("Próxima revisão: 31/12/2027");
    await card.scrollIntoViewIfNeeded();
    await shot("CA01-client-programa-proxima-revisao");
  });

  test("CA02 — ciclo fixo dia 1 mês 3 no catálogo e a concessão em andamento com a revisão no próximo 01/03", async () => {
    await openCatalog(B.novo);
    await page.getByTestId("benefit-competency-edit-review").click();
    await expect(page.getByTestId("edit-review-dialog")).toBeVisible();
    await page.getByTestId("benefit-review-type").selectOption("fixed_cycle");
    await page.getByTestId("benefit-review-cycle-day").fill("1");
    await page.getByTestId("benefit-review-cycle-month").fill("3");
    await shot("CA02-client-ciclo-fixo-dialogo");
    await saveReview(200);
    await expect(page.getByTestId("edit-review-dialog")).toHaveCount(0);
    await expect(page.getByTestId("benefit-competency-review")).toContainText("Do benefício · todo 01/03 · aviso 60 dias antes");
    await shot("CA02-client-ciclo-fixo-catalogo");

    await openFamily(F.anual, "beneficios");
    const card = tid(`benefit-request-${id(401)}`).first();
    await expect(card).toContainText("Auxílio anual E2E 11817");
    await expect(card.getByTestId("benefit-review-line")).toContainText(`Próxima revisão: ${nextMarchFirst()}`);
    await shot("CA02-client-concessao-proximo-01-03");
  });

  test("CA03 — BPC da família Santos: entrada 10/01/2026 e próxima revisão 10/01/2028", async () => {
    await openFamily(F.santos, "ingresso");
    const card = externalCard("BPC E2E 11817");
    await expect(card.getByTestId("benefit-review-line")).toHaveText("Entrada: 10/01/2026 · Próxima revisão: 10/01/2028");
    await card.scrollIntoViewIfNeeded();
    await shot("CA03-client-bpc-entrada-revisao");
  });

  test("CA04/CA05 — antecedência pré-preenchida com 60 na nova competência; meses obrigatórios e 400 fora de 1–365", async () => {
    await openCatalog(B.novo);
    await page.getByTestId("benefit-competency-new").click();
    const sheet = page.getByTestId("benefit-competency-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("benefit-review-notice-days")).toHaveValue("60");
    await sheet.getByTestId("benefit-review-fields").scrollIntoViewIfNeeded();
    await shot("CA05-client-nova-competencia-60");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);

    await page.getByTestId("benefit-competency-edit-review").click();
    await expect(page.getByTestId("edit-review-dialog")).toBeVisible();
    await page.getByTestId("benefit-review-type").selectOption("entry");
    await page.getByTestId("benefit-review-notice-days").fill("400");
    await saveReview(422);
    await expect(page.getByTestId("benefit-review-interval-months-error")).toHaveText(
      "O número de meses é obrigatório para o tipo de vigência «Da entrada».",
    );
    await expect(page.getByTestId("benefit-review-notice-days-error")).toContainText("entre 1 e 365");
    await shot("CA04-CA05-client-erros-no-campo");
    await page.getByTestId("edit-review-cancel").click();
  });

  test("CA06 — competência em uso: \"Editar\" indisponível, \"Editar revisão\" muda para \"Da entrada\" 12 e o histórico guarda o valor anterior", async () => {
    await openCatalog(B.moradia);
    await expect(page.getByTestId("benefit-competency-edit")).toHaveCount(0);
    await expect(page.getByTestId("benefit-competency-in-use-hint")).toBeVisible();
    await expect(page.getByTestId("benefit-competency-review")).toContainText("Sem revisão periódica · aviso 60 dias antes");
    await page.getByTestId("benefit-competency-edit-review").click();
    await expect(page.getByTestId("edit-review-dialog")).toBeVisible();
    await page.getByTestId("benefit-review-type").selectOption("entry");
    await page.getByTestId("benefit-review-interval-months").fill("12");
    await shot("CA06-client-editar-revisao-dialogo");
    await saveReview(200);
    await expect(page.getByTestId("edit-review-dialog")).toHaveCount(0);
    await expect(page.getByTestId("benefit-competency-review")).toContainText("Da entrada · a cada 12 meses · aviso 60 dias antes");
    await expect(page.getByTestId("benefit-competency-edit")).toHaveCount(0);
    await shot("CA06-client-revisao-em-uso");

    const latest = page.getByTestId("benefit-history-entry").first();
    await expect(latest).toContainText("Tipo de vigência");
    await expect(latest).toContainText("Sem revisão periódica");
    await expect(latest).toContainText("Da entrada");
    await expect(latest).toContainText("Meses entre revisões");
    await expect(latest.getByTestId("benefit-history-author")).toBeVisible();
    await latest.scrollIntoViewIfNeeded();
    await shot("CA06-client-historico-antes-depois");
  });

  test("CA08 — família Lima: vencimento 15/05/2027 informado pelo técnico; o \"Recebe\" continua sem ação", async () => {
    await openFamily(F.lima, "ingresso");
    await expect(tid("external-benefits-pbf-value").first()).toContainText("Recebe");
    await tid("pbf-review-action").first().click();
    await expect(page.getByTestId("pbf-review-dialog")).toBeVisible();
    await page.locator("#pbf-review-due-on").click();
    const now = new Date();
    const steps = (2027 - now.getFullYear()) * 12 + (4 - now.getMonth());
    for (let i = 0; i < steps; i++) await page.locator('[aria-label="Next page"]').click();
    await page.locator('[data-reka-calendar-cell-trigger][data-value="2027-05-15"]').click();
    await shot("CA08-client-pbf-dialogo");
    const post = page.waitForResponse((r) => r.url().includes("/pbf-review-dates") && r.request().method() === "POST");
    await page.getByTestId("pbf-review-save").click();
    expect((await post).status()).toBe(201);
    await expect(page.getByTestId("pbf-review-dialog")).toHaveCount(0);
    await expect(tid("pbf-review-value").first()).toContainText("15/05/2027 — informado pelo técnico");
    await expect(tid("external-benefits-pbf-value").first()).toContainText("Recebe");
    await expect(page.locator('[data-testid="social-program-pbf-row"]:visible button')).toHaveCount(0);
    await shot("CA08-client-pbf-informado");
  });

  test("CA09 — família Costa sem data informada: vencimento 20/08/2027 pela atualização cadastral do CadÚnico", async () => {
    await openFamily(F.costa, "ingresso");
    await expect(tid("pbf-review-value").first()).toContainText("20/08/2027 — pela atualização cadastral do CadÚnico");
    await shot("CA09-client-pbf-atualizacao-cadastral");
  });

  test("CA10 — família sem Bolsa Família: sem linha de vencimento e sem ação (a evidência é a ausência); POST 422", async () => {
    await openFamily(F.semPbf, "ingresso");
    await expect(tid("external-benefits-pbf-value").first()).toContainText("Não recebe");
    await expect(page.locator('[data-testid="pbf-review-row"]:visible')).toHaveCount(0);
    await expect(page.locator('[data-testid="pbf-review-action"]:visible')).toHaveCount(0);
    await shot("CA10-client-sem-pbf-ausencia");

    const index = await api("GET", `/families/${id(F.semPbf)}/external-benefits`);
    expect(index.status()).toBe(200);
    const pbf = ((await index.json()) as { data: { pbf: { review: unknown; review_editable: boolean } } }).data.pbf;
    expect(pbf.review).toBeNull();
    expect(pbf.review_editable).toBe(false);
    const store = await api("POST", `/families/${id(F.semPbf)}/pbf-review-dates`, { due_on: "2027-05-15" });
    expect(store.status()).toBe(422);
    const body = (await store.json()) as { error_code?: string };
    expect(body.error_code).toBe("pbf_review_not_applicable");
    await saveJson("CA10-client-post-422", store.status(), { pbf_review: pbf.review, response: body });
  });

  test("CA11 — BPC no catálogo do município: resumo visível, sem \"Editar revisão\" (a evidência é a ausência); PATCH 404", async () => {
    await openCatalog(B.bpc);
    await expect(page.getByTestId("benefit-competency-review")).toContainText("Da entrada · a cada 24 meses · aviso 60 dias antes");
    await expect(page.getByTestId("benefit-competency-edit-review")).toHaveCount(0);
    await expect(page.getByTestId("benefit-competency-new")).toHaveCount(0);
    await shot("CA11-client-bpc-sem-editar-revisao");

    const patch = await api("PATCH", `/municipal-benefits/${id(B.bpc)}/competencies/${id(B.bpc + 20)}/review`, {
      review_type: "none",
      review_notice_days: 30,
    });
    expect(patch.status()).toBe(404);
    await saveJson("CA11-client-patch-404", patch.status(), await patch.json().catch(() => ({})));
  });
});
