import fs from "node:fs";
import path from "node:path";
import { expect, type APIResponse, type Locator, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11818 — sugestão dos benefícios a que a família pode ter acesso (CA01–CA08, CA10–CA12). Spec MANUAL no project
 * `chromium-tenant`, UMA sessão do Master (`throttle:6,1` do login). O CA09 (sensível) fica na spec
 * `sugestao-beneficios-sensivel-11818.spec.ts`.
 *
 * Massa: `E2EBenefitSuggestion11818Seeder` (reaplicar antes da rodada: o CA08 grava um retrato de renda na Rocha).
 * Asserções sempre pelo nome "… E2E 11818": o catálogo E2E tem benefícios de outras HUs que também são sugeridos.
 * Credenciais só por variável de ambiente; nenhum CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava prints e
 * JSONs em `e2e/reports/11818-sugestao-beneficios-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:8000";
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11818-sugestao-beneficios-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011818${String(n).padStart(3, "0")}`;
const [SANTOS, LIMA, SANTOS_RECEBE, ROCHA, ANTONIO_MARIA, OUTRO_MUNICIPIO] = [id(1), id(2), id(3), id(5), id(7), id(8)];
const [BPC, PE_DE_MEIA, MORADIA, PECUNIA, CARTEIRA] = [id(11), id(12), id(13), id(14), id(16)];
const UNIT_NAME = "E2E CRAS Sugestão 11818";
const OTHER_BPC = "00000000-0000-4000-8000-000011726001";

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
test.describe.configure({ mode: "serial" });

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function saveJson(name: string, body: unknown): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await fs.promises.writeFile(path.join(SHOTS, `${name}.json`), `${JSON.stringify(body, null, 2)}\n`);
}

async function apiGet(page: Page, url: string): Promise<APIResponse> {
  const cookies = await page.context().cookies();
  const xsrf = decodeURIComponent(cookies.find((c) => c.name === "XSRF-TOKEN")?.value ?? "");
  return page.context().request.get(`${API_BASE}/api/client${url}`, {
    headers: {
      Accept: "application/json",
      "Accept-Language": "pt-BR",
      Origin: BASE!,
      Referer: `${BASE}/app`,
      "X-Requested-With": "XMLHttpRequest",
      "X-Tenant-UUID": TENANT_UUID,
      "X-XSRF-TOKEN": xsrf,
    },
  });
}

async function count(page: Page, url: string): Promise<number> {
  const res = await apiGet(page, url);
  expect(res.status(), url).toBe(200);
  return ((await res.json()).data ?? []).length;
}

const block = (page: Page): Locator => page.locator('[data-testid="benefit-suggestions-block"]:visible');
const item = (page: Page, benefit: string): Locator =>
  block(page).locator(`[data-testid="benefit-suggestion-item"][data-benefit-uuid="${benefit}"]`);

/** Abre a seção Benefícios e espera a sugestão carregar; devolve o JSON da sugestão. */
async function openSuggestions(page: Page, family: string): Promise<string> {
  const response = page.waitForResponse(
    (r) => r.url().includes(`/families/${family}/benefit-suggestions`) && r.request().method() === "GET",
  );
  await page.goto(`/app/cadastros/familias/${family}?tab=beneficios`);
  await dismissPlatformUpdates(page);
  const res = await response;
  expect(res.status()).toBe(200);
  await expect(block(page)).toBeVisible({ timeout: 15_000 });
  await expect(block(page).locator('[data-testid="benefit-suggestion-item"]').first()).toBeVisible({ timeout: 15_000 });
  return JSON.stringify(await res.json());
}

async function focus(page: Page, locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  await locator.evaluate((el) => el.scrollIntoView({ block: "center" }));
}

test.describe("HU #11818 — sugestão de benefícios no prontuário (Master)", () => {
  test.skip(!BASE, "Defina CLIENT_BASE_URL no ambiente do E2E.");

  let page: Page;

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

  test("CA06 — o auxílio-moradia vem primeiro, Prioritário, com o motivo", async () => {
    await openSuggestions(page, SANTOS);
    const first = block(page).locator('[data-testid="benefit-suggestion-item"]').first();
    await expect(first).toHaveAttribute("data-benefit-uuid", MORADIA);
    await expect(first.getByTestId("benefit-suggestion-priority")).toContainText("Prioritário");
    await expect(first.getByTestId("benefit-suggestion-priority")).toContainText("integrante com 67 anos");
    await expect(first.getByTestId("benefit-suggestion-result")).toHaveText("Pode ter acesso");
    await focus(page, first);
    await shot(page, "CA06-prioritario");
  });

  test("CA01 — BPC pode ter acesso, com a idade e a renda com o limite em reais de hoje", async () => {
    const bpc = item(page, BPC);
    await expect(bpc.getByTestId("benefit-suggestion-result")).toHaveText("Pode ter acesso");
    const checked = bpc.getByTestId("benefit-suggestion-checked");
    await expect(checked).toContainText("integrante com 67 anos");
    await expect(checked).toContainText(/renda per capita de R\$ 200,00/);
    await expect(checked).toContainText(/salário mínimo de hoje \(R\$ [\d.]+,\d{2}\)/);
    await expect(bpc.getByTestId("benefit-suggestion-members")).toContainText("Para: Santos E2E 11818");
    await focus(page, bpc);
    await shot(page, "CA01-bpc-pode-ter-acesso");
  });

  test("CA05 — critério descritivo aparece como avaliação técnica", async () => {
    const pecunia = item(page, PECUNIA);
    const descriptive = pecunia.getByTestId("benefit-suggestion-descriptive");
    await expect(descriptive).toContainText("Há critério que depende de avaliação técnica");
    await expect(descriptive).toContainText("ambulante remanejado pela prefeitura");
    await focus(page, pecunia);
    await shot(page, "CA05-descritivo");
  });

  test('CA03 — o Pé-de-Meia (que falha) não aparece e nada diz "não atende"/"inelegível"', async () => {
    const body = await openSuggestions(page, SANTOS);
    expect(body).not.toContain(PE_DE_MEIA);
    expect(body).not.toContain("Pé-de-Meia E2E 11818");
    await expect(item(page, PE_DE_MEIA)).toHaveCount(0);
    await expect(block(page).getByText("Pé-de-Meia E2E 11818")).toHaveCount(0);
    const text = (await page.locator("body").innerText()).toLowerCase();
    expect(text).not.toContain("não atende");
    expect(text).not.toContain("inelegív");
    await focus(page, block(page).locator('[data-testid="benefit-suggestion-item"]').first());
    await shot(page, "CA03-pe-de-meia-ausente");
  });

  test("CA07 — os atalhos abrem o formulário pré-preenchido e fechar não grava", async () => {
    const before = {
      requests: await count(page, `/families/${SANTOS}/benefit-requests`),
      external: await count(page, `/families/${SANTOS}/external-benefits`),
      documents: await count(page, `/families/${SANTOS}/document-issuances`),
    };

    await item(page, MORADIA).getByTestId("benefit-suggestion-action").click();
    const request = page.locator('[data-testid="benefit-request-form-sheet"]:visible');
    await expect(request).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1500);
    await expect(page.locator('[data-testid="benefit-request-form-benefit"]:visible')).toContainText("Auxílio-moradia E2E 11818");
    await shot(page, "CA07-atalho-solicitacao");
    await page.keyboard.press("Escape");
    await expect(request).toHaveCount(0);

    const bpcAction = item(page, BPC).getByTestId("benefit-suggestion-action");
    await expect(bpcAction).toHaveText("Registrar encaminhamento");
    await bpcAction.click();
    const external = page.locator('[data-testid="external-benefit-form-sheet"]:visible');
    await expect(external).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1500);
    await expect(page.locator('[data-testid="external-benefit-form-benefit"]:visible')).toContainText("BPC E2E 11818");
    await expect(page.locator('[data-testid="external-benefit-form-status-referred"]:visible')).toBeChecked();
    await shot(page, "CA07-atalho-outro-orgao");
    await page.keyboard.press("Escape");
    await expect(external).toHaveCount(0);

    const docAction = item(page, CARTEIRA).getByTestId("benefit-suggestion-action");
    await expect(docAction).toHaveText("Solicitar documento");
    await docAction.click();
    const document = page.locator('[data-testid="document-issuance-form-sheet"]:visible');
    await expect(document).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1500);
    await expect(page.locator('[data-testid="document-issuance-form-document"]:visible')).toContainText(
      "Carteira da Pessoa Idosa E2E 11818",
    );
    await shot(page, "CA07-atalho-documento");
    await page.keyboard.press("Escape");
    await expect(document).toHaveCount(0);

    // Nada foi gravado: as três listas da família continuam iguais.
    expect(await count(page, `/families/${SANTOS}/benefit-requests`)).toBe(before.requests);
    expect(await count(page, `/families/${SANTOS}/external-benefits`)).toBe(before.external);
    expect(await count(page, `/families/${SANTOS}/document-issuances`)).toBe(before.documents);
  });

  test("CA02 — Lima (manual, sem renda): BPC com Dados insuficientes e renda da família em Falta conferir", async () => {
    await openSuggestions(page, LIMA);
    const bpc = item(page, BPC);
    await expect(bpc.getByTestId("benefit-suggestion-result")).toHaveText("Dados insuficientes para conferir");
    await expect(bpc.getByTestId("benefit-suggestion-missing")).toContainText("Falta conferir");
    await expect(bpc.getByTestId("benefit-suggestion-missing")).toContainText("renda da família");
    await focus(page, bpc);
    await shot(page, "CA02-dados-insuficientes");
  });

  test("CA04 — Santos Recebe (BPC já registrado como recebe): o BPC não aparece", async () => {
    const body = await openSuggestions(page, SANTOS_RECEBE);
    expect(body).not.toContain(BPC);
    expect(body).not.toContain("BPC E2E 11818");
    await expect(item(page, BPC)).toHaveCount(0);
    await expect(block(page).getByText("BPC E2E 11818", { exact: true })).toHaveCount(0);
    // Enquadra o ponto da lista (ordem alfabética) onde o BPC E2E 11818 estaria: antes do BPC da massa da #11726.
    const nextBpc = item(page, OTHER_BPC);
    await focus(page, (await nextBpc.count()) > 0 ? nextBpc : block(page).locator('[data-testid="benefit-suggestion-item"]').first());
    await shot(page, "CA04-bpc-registrado-ausente");
  });

  test("CA08 — Rocha: novo retrato de renda (R$ 900,00) tira o auxílio-moradia", async () => {
    await openSuggestions(page, ROCHA);
    await expect(item(page, MORADIA).getByTestId("benefit-suggestion-result")).toHaveText("Pode ter acesso");
    await focus(page, item(page, MORADIA));
    await shot(page, "CA08-antes");

    await page.goto(`/app/cadastros/familias/${ROCHA}?tab=trabalho-renda`);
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
    await shot(page, "CA08-novo-retrato");

    const body = await openSuggestions(page, ROCHA);
    expect(body).not.toContain(MORADIA);
    await expect(item(page, MORADIA)).toHaveCount(0);
    await focus(page, block(page).locator('[data-testid="benefit-suggestion-item"]').first());
    await shot(page, "CA08-depois");
  });

  test("CA10/CA11 — o BPC vale para Maria (deficiência no retrato de saúde), nada para Antônio, e a leitura restrita fica registrada", async () => {
    const audits = "/tenant-audits?filter[event]=restricted_block_read&sort=-id&per_page=50";
    const beforeRes = await apiGet(page, audits);
    expect(beforeRes.status()).toBe(200);
    const beforeIds = ((await beforeRes.json()).data ?? []).map((row: { id?: unknown }) => row.id);

    await openSuggestions(page, ANTONIO_MARIA);
    const bpc = item(page, BPC);
    await expect(bpc.getByTestId("benefit-suggestion-result")).toHaveText("Pode ter acesso");
    await expect(bpc.getByTestId("benefit-suggestion-members")).toHaveText("Para: Maria E2E 11818");
    await expect(bpc.getByTestId("benefit-suggestion-members")).not.toContainText("Antônio");
    await expect(bpc.getByTestId("benefit-suggestion-checked")).toContainText("integrante com deficiência");
    await expect(bpc.getByTestId("benefit-suggestion-checked")).toContainText("condições de saúde");
    await focus(page, bpc);
    await shot(page, "CA10-bpc-para-maria");
    await shot(page, "CA11-deficiencia-retrato");

    const afterRes = await apiGet(page, audits);
    expect(afterRes.status()).toBe(200);
    const rows = ((await afterRes.json()).data ?? []) as Array<Record<string, unknown>>;
    const fresh = rows.filter((row) => !beforeIds.includes(row.id));
    expect(fresh.length, "restricted_block_read novo depois de abrir a sugestão").toBeGreaterThan(0);
    const keep = (row: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(row).filter(([key]) => ["event", "log_name", "subject_type", "description", "created_at"].includes(key)));
    await saveJson("CA11-restricted-block-read", { status: afterRes.status(), new_rows: fresh.map(keep) });
  });

  test("CA12 — família de outro município: a sugestão responde 404 sem dado", async () => {
    const res = await apiGet(page, `/families/${OUTRO_MUNICIPIO}/benefit-suggestions`);
    expect(res.status()).toBe(404);
    const body = await res.json().catch(() => ({}));
    const text = JSON.stringify(body);
    expect(text).not.toContain("E2E 11818");
    expect(text).not.toContain('"data"');
    await saveJson("CA12-outro-municipio-404", { status: res.status(), body });
  });
});
