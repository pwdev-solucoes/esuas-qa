import fs from "node:fs";
import path from "node:path";
import { expect, type APIResponse, type Browser, type Locator, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11816 — benefício sensível só para quem acompanha a família hoje (CA01–CA06). Spec MANUAL no project
 * `chromium-tenant`, três sessões sequenciais (`throttle:6,1` do login: um login por sessão).
 *
 * 1) Técnico do CREAS (`E2E_CLIENT_CREAS_OPERADOR_*`, lotação só no CREAS): CA01 F1 (PAEFI vigente) vê R1; CA02 F2 (PAEFI
 *    desligado) abre a seção, R2 AUSENTE (a evidência é a ausência) e o show de R2 responde 404; CA04 F3 (reingresso)
 *    vê R3; F4 (PAEFI desligado, concessão de U1) sem R4 (ausência, CA06).
 * 2) Técnico do CRAS Centro (`E2E_CLIENT_OPERADOR_*`): CA03 F2 — unidade que registrou R2 continua vendo.
 * 3) Master (`E2E_CLIENT_MASTER_*`): CA05 vê R1, R2 e R3; CA06 apuração 15.6 de U1 no mês de R4: `other_benefits = 1`.
 *
 * Massa: `E2EBenefitSensitive11816Seeder` (reaplicar antes da rodada; datas relativas a hoje — o mês da R4 é m−2).
 * Credenciais só por variável de ambiente; nenhum CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava prints e o JSON
 * do 404 em `e2e/reports/11816-beneficio-sensivel-acompanha-hoje-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:8000";
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(
  __dirname,
  "../../../../e2e/reports/11816-beneficio-sensivel-acompanha-hoje-acceptance/screenshots",
);
const id = (n: number) => `00000000-0000-4000-8000-000011816${String(n).padStart(3, "0")}`;
const [F1, F2, F3, F4] = [id(1), id(2), id(3), id(4)];
const [R1, R2, R3, R4] = [id(101), id(102), id(103), id(104)];
const UNIT = id(90);
const UNIT_NAME = "E2E CRAS Benefícios 11816";
const BENEFIT_NAME = "Auxílio-aluguel sensível E2E 11816";
const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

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

async function saveJson(name: string, status: number, body: unknown): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await fs.promises.writeFile(path.join(SHOTS, `${name}.json`), `${JSON.stringify({ status, body }, null, 2)}\n`);
}

async function apiGet(page: Page, url: string): Promise<APIResponse> {
  const cookies = await page.context().cookies();
  const xsrf = decodeURIComponent(cookies.find((c) => c.name === "XSRF-TOKEN")?.value ?? "");
  return page.context().request.get(`${API_BASE}/api/client${url}`, {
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

const tid = (page: Page, testId: string): Locator => page.locator(`[data-testid="${testId}"]:visible`);

async function loginPage(browser: Browser, cpfVar: string, pwdVar: string): Promise<Page> {
  const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
  await page.goto("/auth/login");
  await loginAsTenantUser(page, credential(cpfVar), credential(pwdVar), { tenantUuid: TENANT_UUID });
  await dismissPlatformUpdates(page);
  return page;
}

/** Abre a seção Benefícios da família e devolve o corpo do index (para provar a ausência no JSON). */
async function openBenefits(page: Page, family: string): Promise<string> {
  const index = page.waitForResponse(
    (r) => r.url().includes(`/families/${family}/benefit-requests`) && !r.url().includes("options") && r.request().method() === "GET",
  );
  await page.goto(`/app/cadastros/familias/${family}?tab=beneficios`);
  await dismissPlatformUpdates(page);
  await expect(tid(page, "benefit-request-register-action").first()).toBeVisible({ timeout: 15_000 });
  const body = JSON.stringify(await (await index).json());
  await page.waitForTimeout(700);
  return body;
}

async function sees(page: Page, family: string, request: string, shotName: string): Promise<void> {
  const body = await openBenefits(page, family);
  expect(body).toContain(request);
  const row = tid(page, `benefit-request-${request}`).first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row).toContainText(BENEFIT_NAME);
  await shot(page, shotName);
}

async function doesNotSee(page: Page, family: string, request: string, shotName: string): Promise<void> {
  const body = await openBenefits(page, family);
  expect(body).not.toContain(request);
  expect(body).not.toContain(BENEFIT_NAME);
  await expect(page.locator(`[data-testid="benefit-request-${request}"]`)).toHaveCount(0);
  await expect(page.getByText(BENEFIT_NAME)).toHaveCount(0);
  await shot(page, shotName);
}

test.describe("HU #11816 — benefício sensível só para quem acompanha a família hoje", () => {
  test("CREAS — CA01 vê com o PAEFI vigente; CA02 não vê depois do desligamento (e o show é 404); CA04 volta a ver no reingresso; F4 sem R4", async ({
    browser,
  }) => {
    const creas = await loginPage(browser, "E2E_CLIENT_CREAS_OPERADOR_CPF", "E2E_CLIENT_CREAS_OPERADOR_PASSWORD");
    try {
      // CA01 — acompanha hoje vê.
      await sees(creas, F1, R1, "CA01-creas-acompanha-ve");
      expect((await apiGet(creas, `/families/${F1}/benefit-requests/${R1}`)).status()).toBe(200);

      // CA02 — já acompanhou: o prontuário abre, o sensível não aparece e o show é 404 (a evidência é a ausência).
      await doesNotSee(creas, F2, R2, "CA02-creas-desligado-nao-ve");
      const show = await apiGet(creas, `/families/${F2}/benefit-requests/${R2}`);
      expect(show.status(), "show do sensível para a unidade que só acompanhou").toBe(404);
      const showBody = await show.json().catch(() => ({}));
      expect(JSON.stringify(showBody)).not.toContain(BENEFIT_NAME);
      await saveJson("CA02-creas-show-404", show.status(), showBody);

      // CA04 — novo acompanhamento devolve o acesso.
      await sees(creas, F3, R3, "CA04-creas-reingresso-ve");

      // CA06 (parte) — F4: o CREAS só acompanhou; a concessão de U1 não aparece (ausência).
      await doesNotSee(creas, F4, R4, "CA06-creas-f4-nao-ve");
    } finally {
      await creas.close();
    }
  });

  test("CRAS Centro — CA03 a unidade que registrou continua vendo, mesmo sem acompanhar a família", async ({ browser }) => {
    const centro = await loginPage(browser, "E2E_CLIENT_OPERADOR_CPF", "E2E_CLIENT_OPERADOR_PASSWORD");
    try {
      await sees(centro, F2, R2, "CA03-cras-registrou-ve");
      expect((await apiGet(centro, `/families/${F2}/benefit-requests/${R2}`)).status()).toBe(200);
    } finally {
      await centro.close();
    }
  });

  test("Master — CA05 vê as concessões das três famílias; CA06 a apuração 15.6 de U1 continua contando", async ({ browser }) => {
    const master = await loginPage(browser, "E2E_CLIENT_MASTER_CPF", "E2E_CLIENT_MASTER_PASSWORD");
    try {
      await sees(master, F1, R1, "CA05-master-f1");
      await sees(master, F2, R2, "CA05-master-f2");
      await sees(master, F3, R3, "CA05-master-f3");

      // CA06 — a concessão R4 (mês m−2) segue contada em "Outros benefícios" de U1 (F4 já não é vista pelo CREAS).
      const now = new Date();
      const month = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      await master.goto("/app/prestacao-contas/apuracao-atendimentos");
      await dismissPlatformUpdates(master);
      await expect(master.getByTestId("eventual-benefit-counters")).toBeVisible({ timeout: 15_000 });
      const choose = async (trigger: Locator, option: string | RegExp) => {
        await trigger.click();
        await master.getByRole("option", { name: option }).first().click();
      };
      await choose(master.locator("#siap-exercise"), String(month.getFullYear()));
      await master.waitForTimeout(700);
      await choose(master.locator("#siap-month"), new RegExp(MONTHS[month.getMonth()], "i"));
      await master.waitForTimeout(700);
      const report = master.waitForResponse((r) => r.url().includes("/attendance-reports") && r.url().includes(UNIT));
      await choose(master.locator("#attendance-report-unit"), UNIT_NAME);
      expect((await report).status()).toBe(200);
      await master.waitForTimeout(700);
      await expect(master.getByTestId(`eventual-benefit-value-other_benefits-${UNIT}`)).toHaveText("1");
      await shot(master, "CA06-15-6-filtros");
      await master.getByTestId(`eventual-benefit-group-${UNIT}`).scrollIntoViewIfNeeded();
      await shot(master, "CA06-15-6");
    } finally {
      await master.close();
    }
  });
});
