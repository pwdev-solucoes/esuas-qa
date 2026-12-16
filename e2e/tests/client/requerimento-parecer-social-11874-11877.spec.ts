import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, type APIResponse, type Browser, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11874 (requerente e parecer social) e HU #11877 (requerimento em PDF). Spec MANUAL no project `chromium-tenant`.
 *
 * Complementa os cenários E2E-086/E2E-087 com o que o formato de cenário não expressa: o download do PDF com
 * `content-type: application/pdf` (e o corpo começando por `%PDF`), o diálogo de avisos do preflight e as respostas
 * 403/404/409 da API.
 *
 * Sessões (`throttle:6,1` no login — no máximo 4 logins aqui): Ana, assistente social (`E2E_CLIENT_SOCIAL_WORKER_*`);
 * Bruno, psicólogo (`E2E_CLIENT_PSYCHOLOGIST_*`); Master (`E2E_CLIENT_MASTER_*`); e a assistente social da organização
 * B sem secretaria (`E2E_CLIENT_ORG_B_SOCIAL_WORKER_*`).
 *
 * Massa: `E2EBenefitRequirement11877Seeder` (reaplicar antes da rodada — esta spec inclui um parecer na …107).
 * Credenciais só por variável de ambiente; nenhum CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava prints,
 * PDFs e JSON em `e2e/reports/11877-requerimento-parecer-social-acceptance/screenshots/`.
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:8000";
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11877-requerimento-parecer-social-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011877${String(n).padStart(3, "0")}`;
const FAMILY = id(1);
const ORG_B = id(900);
const ORG_B_FAMILY = id(2);
const MORADIA = "Auxílio-moradia E2E 11877";
const MARIA = "Maria Silva E2E 11877";
const PEDRO = "Pedro Silva E2E 11877";
const SENSITIVE_NAME = "Auxílio sensível E2E 11877";
const OPINION_CA07 = "Parecer incluído na correção da concessão antiga (texto fictício do E2E).";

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

async function saveFile(name: string, body: Buffer | string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await fs.promises.writeFile(path.join(SHOTS, name), body);
}

async function api(page: Page, method: "GET" | "POST", url: string, tenantUuid = TENANT_UUID): Promise<APIResponse> {
  const cookies = await page.context().cookies();
  const xsrf = decodeURIComponent(cookies.find((c) => c.name === "XSRF-TOKEN")?.value ?? "");
  const token = await page.evaluate(() => window.localStorage.getItem("app-token"));
  return page.context().request.fetch(`${API_BASE}/api/client${url}`, {
    method,
    data: method === "POST" ? {} : undefined,
    headers: {
      Accept: "application/json",
      Origin: BASE!,
      Referer: `${BASE}/app`,
      "X-Requested-With": "XMLHttpRequest",
      "X-Tenant-UUID": tenantUuid,
      "X-XSRF-TOKEN": xsrf,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

const tid = (page: Page, testId: string) => page.locator(`[data-testid="${testId}"]:visible`);

async function loginPage(browser: Browser, cpfVar: string, pwdVar: string, tenantUuid = TENANT_UUID): Promise<Page> {
  // Este spec loga quatro usuários seguidos: zera o rate-limiter do login quando a stack permite.
  if (process.env.E2E_CACHE_CLEAR_CMD) {
    try {
      execSync(process.env.E2E_CACHE_CLEAR_CMD, { stdio: "ignore", shell: "/bin/bash" });
    } catch {
      // stack sem acesso ao artisan: segue e deixa o 429 aparecer.
    }
  }
  const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
  await page.goto("/auth/login");
  await loginAsTenantUser(page, credential(cpfVar), credential(pwdVar), { tenantUuid });
  await dismissPlatformUpdates(page);
  return page;
}

async function openBenefits(page: Page, family = FAMILY, anchor = id(101)): Promise<void> {
  await page.goto(`/app/cadastros/familias/${family}?tab=beneficios`);
  await dismissPlatformUpdates(page);
  await expect(tid(page, `benefit-request-${anchor}`).first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500);
}

/**
 * Clica em "Gerar requerimento em PDF" (confirmando o diálogo de avisos quando `confirm`) e devolve a resposta do PDF
 * e o arquivo baixado. O formato de cenário não tem assert de download nem de rede — por isso esta spec existe.
 */
async function generate(page: Page, uuid: string, confirm: boolean): Promise<{ contentType: string; body: Buffer; filename: string }> {
  const pdfResponse = page.waitForResponse(
    (r) => r.url().includes(`/benefit-requests/${uuid}/requirement-pdf`) && !r.url().includes("preflight"),
    { timeout: 30_000 },
  );
  const download = page.waitForEvent("download", { timeout: 30_000 });
  await tid(page, `benefit-request-requirement-${uuid}`).first().click();
  if (confirm) {
    await expect(tid(page, `benefit-request-requirement-dialog-${uuid}`).first()).toBeVisible({ timeout: 10_000 });
    await tid(page, "benefit-request-requirement-confirm").first().click();
  }
  const response = await pdfResponse;
  const file = await download;
  const filePath = await file.path();
  const body = filePath ? await fs.promises.readFile(filePath) : Buffer.from(await response.body());
  return { contentType: response.headers()["content-type"] ?? "", body, filename: file.suggestedFilename() };
}

function expectPdf(result: { contentType: string; body: Buffer; filename: string }): void {
  expect(result.contentType).toContain("application/pdf");
  expect(result.body.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(result.filename).toMatch(/\.pdf$/i);
}

test.describe("HU #11874/#11877 — assistente social (Ana)", () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    page = await loginPage(browser, "E2E_CLIENT_SOCIAL_WORKER_CPF", "E2E_CLIENT_SOCIAL_WORKER_PASSWORD");
  });

  test.afterAll(async () => {
    await page?.close();
  });

  test("#11874 CA01 — o requerente vem sugerido com o Responsável Familiar e pode ser trocado", async () => {
    await openBenefits(page);
    await tid(page, "benefit-request-register-action").first().click();
    await expect(tid(page, "benefit-request-form-sheet")).toBeVisible();
    await tid(page, "benefit-request-form-benefit").click();
    await page.getByRole("option", { name: MORADIA }).first().click();
    const requester = tid(page, "benefit-request-form-requester");
    await expect(requester).toContainText(MARIA, { timeout: 10_000 });
    await requester.click();
    await expect(page.getByRole("option", { name: new RegExp(PEDRO) })).toBeVisible();
    await shot(page, "11874-CA01-requerente-sugerido");
    // fecha a lista do requerente e cancela o formulário pelo botão (o Escape pode parar no select).
    await page.keyboard.press("Escape");
    await tid(page, "benefit-request-form-sheet").getByRole("button", { name: "Cancelar" }).click();
    await expect(page.locator('[data-testid="benefit-request-form-sheet"]')).toBeHidden({ timeout: 10_000 });
  });

  test("#11874 CA02 / #11877 CA03 — Maria é a requerente e Pedro o destinatário", async () => {
    await openBenefits(page);
    const card = tid(page, `benefit-request-${id(104)}`).first();
    await expect(tid(page, `benefit-request-requester-${id(104)}`).first()).toContainText(MARIA);
    await expect(card).toContainText(PEDRO);
    await shot(page, "11874-CA02-requerente-e-destinatario");

    const pdf = await generate(page, id(104), false);
    expectPdf(pdf);
    await saveFile("11877-CA03-CA04-requerente-destinatario.pdf", pdf.body);
  });

  test("#11874 CA05 / #11877 CA02 — não concessão com motivo e parecer; o PDF sai", async () => {
    await openBenefits(page);
    await expect(tid(page, `benefit-request-status-${id(103)}`).first()).toContainText(/Não concedida/i);
    await expect(tid(page, `benefit-request-opinion-text-${id(103)}`).first()).toBeVisible();
    await shot(page, "11874-CA05-nao-concessao-com-parecer");

    const pdf = await generate(page, id(103), false);
    expectPdf(pdf);
    await saveFile("11877-CA02-nao-concedido.pdf", pdf.body);
  });

  test("#11874 CA07 — concessão antiga sem parecer: \"Parecer não registrado\" e inclusão pela correção", async () => {
    await openBenefits(page);
    await expect(tid(page, `benefit-request-opinion-missing-${id(107)}`).first()).toContainText(/Parecer não registrado/i);
    await shot(page, "11874-CA07-parecer-nao-registrado");

    const add = tid(page, `benefit-request-action-add_opinion-${id(107)}`).first();
    if (!(await add.isVisible())) await tid(page, `benefit-request-expand-${id(107)}`).first().click();
    await tid(page, `benefit-request-action-add_opinion-${id(107)}`).first().click();
    await expect(tid(page, "benefit-opinion-dialog")).toBeVisible();
    await tid(page, "benefit-opinion-text").fill(OPINION_CA07);
    await tid(page, "benefit-opinion-submit").click();
    await expect(tid(page, `benefit-request-opinion-text-${id(107)}`).first()).toContainText(OPINION_CA07, { timeout: 15_000 });
    await shot(page, "11874-CA07-parecer-incluido");
  });

  test("#11877 CA01/CA06 — concedida com parecer: sem avisos, baixa direto um application/pdf", async () => {
    await openBenefits(page);
    const pdf = await generate(page, id(102), false);
    expectPdf(pdf);
    await expect(tid(page, "benefit-request-requirement-warning")).toHaveCount(0);
    await expect(tid(page, `benefit-request-requirement-${id(102)}`).first()).toBeEnabled();
    await shot(page, "11877-CA01-requerimento-gerado");
    await saveFile("11877-CA01-concedido.pdf", pdf.body);
  });

  test("#11877 CA05 — benefício sem fundamento normativo: avisa e gera se confirmar", async () => {
    await openBenefits(page);
    const pdfResponse = page.waitForResponse(
      (r) => r.url().includes(`/benefit-requests/${id(110)}/requirement-pdf`) && !r.url().includes("preflight"),
      { timeout: 30_000 },
    );
    const download = page.waitForEvent("download", { timeout: 30_000 });
    await tid(page, `benefit-request-requirement-${id(110)}`).first().click();
    await expect(tid(page, `benefit-request-requirement-dialog-${id(110)}`).first()).toBeVisible({ timeout: 10_000 });
    await expect(tid(page, "benefit-request-requirement-warning").first()).toContainText(/fundamento normativo/i);
    await shot(page, "11877-CA05-aviso-base-legal");
    await tid(page, "benefit-request-requirement-confirm").first().click();
    const response = await pdfResponse;
    await download;
    expect(response.headers()["content-type"]).toContain("application/pdf");
  });

  test("#11877 CA08 — em análise: o requerimento sai (parecer \"Aguardando parecer social\")", async () => {
    await openBenefits(page);
    const pdf = await generate(page, id(101), false);
    expectPdf(pdf);
    await saveFile("11877-CA08-em-analise.pdf", pdf.body);
  });

  test("#11877 CA09 — cancelada: sem a ação; o GET direto responde 409", async () => {
    await openBenefits(page);
    await expect(tid(page, `benefit-request-status-${id(105)}`).first()).toContainText(/Cancelada/i);
    await expect(page.locator(`[data-testid="benefit-request-requirement-${id(105)}"]`)).toHaveCount(0);
    await shot(page, "11877-CA09-cancelada-sem-acao");

    const res = await api(page, "GET", `/families/${FAMILY}/benefit-requests/${id(105)}/requirement-pdf`);
    expect(res.status()).toBe(409);
    const body = await res.json().catch(() => ({}));
    expect(JSON.stringify(body)).toContain("benefit_request_cancelled_no_requirement");
    await saveFile("11877-CA09-get-409.json", `${JSON.stringify({ status: res.status(), body }, null, 2)}\n`);
  });

  test("#11877 CA10 — sensível de outra unidade: não aparece e o GET direto responde 404", async () => {
    await openBenefits(page);
    await expect(page.locator(`[data-testid="benefit-request-${id(106)}"]`)).toHaveCount(0);
    await expect(page.getByText(SENSITIVE_NAME)).toHaveCount(0);
    const res = await api(page, "GET", `/families/${FAMILY}/benefit-requests/${id(106)}/requirement-pdf`);
    expect(res.status()).toBe(404);
    expect(await res.text()).not.toContain(SENSITIVE_NAME);
  });

  test("#11877 CA12 — solicitação de outro município: 404", async () => {
    const res = await api(page, "GET", `/families/${ORG_B_FAMILY}/benefit-requests/${id(109)}/requirement-pdf`);
    expect(res.status()).toBe(404);
  });
});

test.describe("HU #11874 — quem não é assistente social", () => {
  test("CA08 — psicólogo: sem Conceder/Não conceder, aviso fixo e POST /grant 403", async ({ browser }) => {
    const page = await loginPage(browser, "E2E_CLIENT_PSYCHOLOGIST_CPF", "E2E_CLIENT_PSYCHOLOGIST_PASSWORD");
    try {
      await openBenefits(page);
      await expect(page.locator(`[data-testid="benefit-request-action-grant-${id(101)}"]`)).toHaveCount(0);
      await expect(page.locator(`[data-testid="benefit-request-action-deny-${id(101)}"]`)).toHaveCount(0);
      await expect(tid(page, `benefit-request-outcome-block-${id(101)}`).first()).toContainText(
        "O desfecho do benefício é atribuição do assistente social.",
      );
      await shot(page, "11874-CA08-psicologo-sem-desfecho");

      for (const action of ["grant", "deny"]) {
        const res = await api(page, "POST", `/families/${FAMILY}/benefit-requests/${id(101)}/${action}`);
        expect(res.status(), `POST /${action}`).toBe(403);
        expect(JSON.stringify(await res.json())).toContain("outcome_requires_social_worker");
      }
    } finally {
      await page.close();
    }
  });

  test("CA09 — Master sem lotação de assistente social: POST /grant 403", async ({ browser }) => {
    const page = await loginPage(browser, "E2E_CLIENT_MASTER_CPF", "E2E_CLIENT_MASTER_PASSWORD");
    try {
      await openBenefits(page);
      await expect(page.locator(`[data-testid="benefit-request-action-grant-${id(101)}"]`)).toHaveCount(0);
      const res = await api(page, "POST", `/families/${FAMILY}/benefit-requests/${id(101)}/grant`);
      expect(res.status()).toBe(403);
      expect(JSON.stringify(await res.json())).toContain("outcome_requires_social_worker");
    } finally {
      await page.close();
    }
  });
});

test.describe("HU #11877 — organização sem secretaria", () => {
  test("CA07 — avisa que o cabeçalho sairá sem a secretaria e gera se confirmar", async ({ browser }) => {
    const page = await loginPage(browser, "E2E_CLIENT_ORG_B_SOCIAL_WORKER_CPF", "E2E_CLIENT_ORG_B_SOCIAL_WORKER_PASSWORD", ORG_B);
    try {
      await openBenefits(page, ORG_B_FAMILY, id(109));
      const pdfResponse = page.waitForResponse(
        (r) => r.url().includes(`/benefit-requests/${id(109)}/requirement-pdf`) && !r.url().includes("preflight"),
        { timeout: 30_000 },
      );
      const download = page.waitForEvent("download", { timeout: 30_000 });
      await tid(page, `benefit-request-requirement-${id(109)}`).first().click();
      await expect(tid(page, `benefit-request-requirement-dialog-${id(109)}`).first()).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('[data-testid="benefit-request-requirement-warning"]:visible', { hasText: /secretaria/i })).toHaveCount(1);
      await shot(page, "11877-CA07-aviso-sem-secretaria");
      await tid(page, "benefit-request-requirement-confirm").first().click();
      const response = await pdfResponse;
      await download;
      expect(response.headers()["content-type"]).toContain("application/pdf");
    } finally {
      await page.close();
    }
  });
});
