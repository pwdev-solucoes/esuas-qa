import fs from "node:fs";
import path from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11734 — emissão de documento (seção "Documentos" do grupo "Atendimento" do prontuário). Spec MANUAL no project
 * `chromium-tenant`, 1 login do Master (`E2E_CLIENT_MASTER_CPF`/`_PASSWORD`), CA01–CA05 e CA07. Massa:
 * `E2EDocumentIssuances11734Seeder` (reaplicar antes de cada rodada; datas relativas a hoje). Nenhum CPF, senha, nome
 * real ou número de documento real aqui. Com CAPTURE_EVIDENCE=1 grava os prints em
 * `e2e/reports/11734-emissao-documento-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11734-emissao-documento-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011734${String(n).padStart(3, "0")}`;
const FAMILY = id(1);
const UNIT = id(90);
const UNIT_NAME = "E2E CRAS Documentos 11734";
const ELDERLY_CARD = "Carteira da Pessoa Idosa E2E 11734";
const MEMBER_NAME = "E2E 11734 Pessoa Idosa";
const AGENCY = "Secretaria de Assistência Social (E2E)";
const D1 = id(101);
const D2 = id(102);
const D3 = id(103);
const D4 = id(104);
const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 } });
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
function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
function addMonthsNoOverflow(d: Date, n: number): Date {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last));
}
const monthStart = () => new Date(today().getFullYear(), today().getMonth(), 1);
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const br = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
/** Validade = início + N meses − 1 dia, sem overflow (mesma conta do servidor; a tela exibe o retorno dele). */
const validUntil = (start: Date, months: number) => addDays(addMonthsNoOverflow(start, months), -1);

let page: Page;

async function shot(name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

const tid = (testId: string): Locator => page.locator(`[data-testid="${testId}"]:visible`);

async function openDocuments(): Promise<void> {
  await page.goto(`/app/cadastros/familias/${FAMILY}?tab=documentos`);
  await dismissPlatformUpdates(page);
  await expect(tid("document-issuance-register-action").first()).toBeVisible({ timeout: 15_000 });
  await expect(tid(`document-issuance-${D3}`).first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(700);
}

async function choose(trigger: Locator, option: string | RegExp): Promise<void> {
  await trigger.click();
  await page.getByRole("option", { name: option }).first().click();
}

/** Espera o POST da ação do card (`issue`, `decline`) e confere 2xx. */
async function confirmAction(uuid: string, confirm: string, pathPart: string): Promise<void> {
  const response = page.waitForResponse((r) => r.url().includes(`/${uuid}/${pathPart}`) && r.request().method() === "POST");
  await tid(confirm).click();
  expect((await response).status()).toBeLessThan(300);
  await page.waitForTimeout(700);
}

/** Percorre as linhas "Correção" da auditoria até achar a que traz o texto esperado no detalhe. */
async function openCorrectionWith(text: string): Promise<Locator> {
  const rows = page.getByTestId("tenant-audit-row").filter({ hasText: "Correção" });
  const count = await rows.count();
  for (let i = 0; i < count; i++) {
    const detail = page.getByTestId("tenant-audit-detail");
    if (await detail.isVisible()) {
      await detail.getByRole("button", { name: "Fechar" }).click();
      await expect(detail).toBeHidden({ timeout: 10_000 });
    }
    // menu ⋮ da linha (padrão de listagem): abre o menu antes de "Ver detalhe"
    await rows.nth(i).getByTestId("tenant-audit-actions-trigger").click();
    await rows.nth(i).page().getByTestId("tenant-audit-view-detail").click();
    await expect(detail).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(400);
    const changes = detail.getByTestId("audit-value-changes");
    if ((await changes.count()) > 0 && (await changes.innerText()).includes(text)) return detail;
  }
  throw new Error(`Nenhuma correção com "${text}" no detalhe.`);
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

test.describe("HU #11734 — emissão de documento (Master)", () => {
  test("CA01 — registrar a emissão: Emitido, órgão emissor da competência e validade de 36 meses", async () => {
    await openDocuments();
    await expect(tid(`document-issuance-status-${D1}`)).toHaveText("Solicitado");
    await tid(`document-issuance-issue-${D1}`).click();
    await expect(tid("document-issue-sheet")).toBeVisible();
    await page.waitForTimeout(1_500); // o detalhe carrega e pré-preenche a data e a validade calculada
    const expected = validUntil(today(), 36);
    await expect(tid("document-issue-date")).toHaveValue(iso(today()));
    await expect(tid("document-issue-agency")).toHaveValue(AGENCY);
    await expect(tid("document-issue-valid-until")).toHaveValue(iso(expected));
    await tid("document-issue-number").fill("E2E-11734-201");
    await confirmAction(D1, "document-issue-confirm", "issue");

    await expect(tid(`document-issuance-status-${D1}`)).toHaveText("Emitido");
    await expect(tid(`document-issuance-agency-${D1}`)).toHaveText(AGENCY);
    await expect(tid(`document-issuance-valid-until-${D1}`)).toHaveText(`Válido até ${br(expected)}`);
    await expect(tid(`document-issuance-adjusted-${D1}`)).toHaveCount(0);
    await expect(tid(`document-issuance-member-${D1}`)).toContainText(MEMBER_NAME);
    await tid(`document-issuance-${D1}`).scrollIntoViewIfNeeded();
    await shot("CA01-emitido-orgao-e-validade");
  });

  test("CA02 — integrante obrigatório: a solicitação não é salva e o campo Integrante avisa", async () => {
    await openDocuments();
    const options = page.waitForResponse((r) => r.url().includes("/document-issuances/options"));
    await tid("document-issuance-register-action").first().click();
    await expect(tid("document-issuance-form-sheet")).toBeVisible();
    await options;
    await page.waitForTimeout(1_500);
    if (await tid("document-issuance-form-unit").count()) await choose(tid("document-issuance-form-unit"), UNIT_NAME);
    await page.waitForTimeout(700);
    await choose(tid("document-issuance-form-document"), ELDERLY_CARD);
    await expect(tid("document-issuance-form-summary")).toBeVisible();

    // A validação local barra antes do POST; se deixar passar, o servidor devolve 422 no mesmo campo (Pest CT01).
    await tid("document-issuance-form-submit").click();
    await expect(tid("document-issuance-form-member-error")).toHaveText("Informe o integrante da família.");
    await expect(tid("document-issuance-form-sheet")).toBeVisible();
    await shot("CA02-integrante-obrigatorio");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
  });

  test("CA03 — ajustar a validade ao documento: valor salvo, marcado e a Correção na auditoria com antes → depois", async () => {
    await openDocuments();
    const calculated = validUntil(monthStart(), 36);
    const adjusted = addDays(calculated, -30);
    await expect(tid(`document-issuance-valid-until-${D4}`)).toHaveText(`Válido até ${br(calculated)}`);

    const show = page.waitForResponse((r) => r.url().includes(`/document-issuances/${D4}`) && r.request().method() === "GET");
    await tid(`document-issuance-correct-${D4}`).click();
    await expect(tid("document-correct-sheet")).toBeVisible();
    await show;
    await page.waitForTimeout(700);
    await expect(tid("document-correct-valid-until")).toHaveValue(iso(calculated));
    await tid("document-correct-valid-until").fill(iso(adjusted));
    await expect(tid("document-correct-adjusted")).toBeVisible();
    await shot("CA03-correcao-da-validade");
    const update = page.waitForResponse((r) => r.url().includes(`/document-issuances/${D4}`) && r.request().method() === "PUT");
    await tid("document-correct-confirm").click();
    expect((await update).status()).toBeLessThan(300);
    await page.waitForTimeout(700);

    await expect(tid(`document-issuance-valid-until-${D4}`)).toHaveText(`Válido até ${br(adjusted)}`);
    await expect(tid(`document-issuance-adjusted-${D4}`)).toHaveText("Validade ajustada");
    await expect(tid(`document-issuance-adjusted-hint-${D4}`)).toContainText(br(calculated));
    await tid(`document-issuance-${D4}`).scrollIntoViewIfNeeded();
    await shot("CA03-validade-ajustada-no-card");

    await page.goto("/app/auditoria");
    await dismissPlatformUpdates(page);
    await expect(page.getByTestId("tenant-audit-table")).toBeVisible({ timeout: 20_000 });
    await page.getByRole("combobox", { name: "Tipo de ação" }).click();
    await page.getByRole("option", { name: "Correção", exact: true }).click();
    await page.getByTestId("tenant-audit-apply").click();
    await expect(page.getByTestId("tenant-audit-row").first()).toContainText("Correção", { timeout: 15_000 });
    await page.waitForTimeout(1_500);
    const detail = await openCorrectionWith(`${br(calculated)} → ${br(adjusted)}`);
    await expect(page.getByTestId("tenant-audit-detail-event")).toContainText("Correção");
    const changes = detail.getByTestId("audit-value-changes");
    await expect(changes).toContainText(`Validade: ${br(calculated)} → ${br(adjusted)}`);
    // D09: o número do documento nunca aparece na trilha.
    await expect(detail).not.toContainText("E2E-11734-104");
    await shot("CA03-auditoria-correcao-validade");
  });

  test("CA04 — documento vencido: Vencido e Solicitar nova emissão mantém o anterior no histórico", async () => {
    await openDocuments();
    await expect(tid(`document-issuance-status-${D3}`)).toHaveText("Emitido");
    await expect(tid(`document-issuance-expired-${D3}`)).toHaveText("Vencido");
    await expect(tid(`document-issuance-valid-until-${D3}`)).toHaveText(`Válido até ${br(addDays(today(), -1))}`);
    await tid(`document-issuance-${D3}`).scrollIntoViewIfNeeded();
    await shot("CA04-vencido");

    const options = page.waitForResponse((r) => r.url().includes("/document-issuances/options"));
    await tid(`document-issuance-request-again-${D3}`).click();
    await expect(tid("document-issuance-form-sheet")).toBeVisible();
    await options;
    await page.waitForTimeout(1_500);
    await expect(tid("document-issuance-form-date")).toHaveValue(iso(today()));
    await expect(tid("document-issuance-form-document")).toContainText(ELDERLY_CARD);
    await expect(tid("document-issuance-form-member")).toContainText(MEMBER_NAME);
    if (await tid("document-issuance-form-unit").count()) await choose(tid("document-issuance-form-unit"), UNIT_NAME);
    await page.waitForTimeout(700);
    const created = page.waitForResponse((r) => /\/document-issuances$/.test(r.url()) && r.request().method() === "POST");
    await tid("document-issuance-form-submit").click();
    const res = await created;
    expect(res.status()).toBe(201);
    const uuid = ((await res.json()) as { data: { uuid: string } }).data.uuid;
    await page.waitForTimeout(700);

    await expect(tid(`document-issuance-status-${uuid}`)).toHaveText("Solicitado");
    await expect(tid(`document-issuance-expired-${D3}`)).toHaveText("Vencido");
    await tid(`document-issuance-${uuid}`).scrollIntoViewIfNeeded();
    await shot("CA04-nova-solicitacao-e-anterior-no-historico");
  });

  test("CA05 — Não emitido: sem motivo não salva; com motivo passa a Não emitido", async () => {
    await openDocuments();
    await expect(tid(`document-issuance-status-${D2}`)).toHaveText("Solicitado");
    await tid(`document-issuance-decline-${D2}`).click();
    await expect(tid("document-decline-dialog")).toBeVisible();
    await page.waitForTimeout(700);
    await tid("document-decline-confirm").click();
    await expect(tid("document-decline-reason-error")).toHaveText("Informe o motivo da não emissão.");
    await expect(tid("document-decline-dialog")).toBeVisible();
    await shot("CA05-sem-motivo-recusado");

    await tid("document-decline-reason").fill("Cenário E2E: documentação incompleta (fictício).");
    await confirmAction(D2, "document-decline-confirm", "decline");
    await expect(tid(`document-issuance-status-${D2}`)).toHaveText("Não emitido");
    await expect(tid(`document-issuance-not-issued-${D2}`)).toContainText("documentação incompleta");
    await tid(`document-issuance-${D2}`).scrollIntoViewIfNeeded();
    await shot("CA05-nao-emitido-com-motivo");
  });

  test("CA07 — 15.6 da unidade: documentos emitidos no mês não contam (a evidência é a ausência)", async () => {
    const month = monthStart();
    await page.goto("/app/prestacao-contas/apuracao-atendimentos");
    await dismissPlatformUpdates(page);
    await expect(page.getByTestId("eventual-benefit-counters")).toBeVisible({ timeout: 15_000 });
    await choose(page.locator("#siap-exercise"), String(month.getFullYear()));
    await page.waitForTimeout(700);
    await choose(page.locator("#siap-month"), new RegExp(MONTHS[month.getMonth()], "i"));
    await page.waitForTimeout(700);
    const report = page.waitForResponse((r) => r.url().includes("/attendance-reports") && r.url().includes(UNIT));
    await choose(page.locator("#attendance-report-unit"), UNIT_NAME);
    expect((await report).status()).toBe(200);
    await page.waitForTimeout(700);

    // U1 tem D4 (Carteira da Pessoa Idosa), D5 (Declaração) e D1 emitidos no mês e nenhum benefício eventual:
    // todo contador da unidade é 0 (ou a unidade aparece sem dado de benefício eventual).
    const values = page.locator(`[data-testid^="eventual-benefit-value-"][data-testid$="-${UNIT}"]`);
    const n = await values.count();
    if (n === 0) {
      await expect(page.getByTestId(`eventual-benefit-missing-${UNIT}`)).toBeVisible();
    }
    for (let i = 0; i < n; i++) {
      await expect(values.nth(i)).toHaveText("0");
    }
    await page.getByTestId(`eventual-benefit-unit-${UNIT}`).scrollIntoViewIfNeeded();
    await shot("CA07-15-6-sem-contagem");
  });
});
