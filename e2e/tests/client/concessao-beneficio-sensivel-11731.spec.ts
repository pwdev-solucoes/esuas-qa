import fs from "node:fs";
import path from "node:path";
import { expect, type APIResponse, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11731 — benefício municipal SENSÍVEL e isolamento (CA13, CA15). Spec MANUAL no project `chromium-tenant`.
 *
 * Arranjo (sessão única, `throttle:6,1`): 1) sessão herdada do `chromium-tenant` = técnico do CRAS Centro
 * (`E2E_CLIENT_OPERADOR_*`), que acompanha a família …004 mas NÃO registrou nem acompanha pelo CREAS: não vê o
 * registro sensível …111 nem o nome do benefício (a evidência é a ausência) e o show responde 404; vê o registro
 * …112 do próprio CRAS. 2) técnico do CREAS (`E2E_CLIENT_CREAS_OPERADOR_*`, unidade que registrou e acompanha) vê.
 * 3) Master (`E2E_CLIENT_MASTER_*`) vê. CA15: família de outro tenant/inexistente ⇒ 404 sem dados pessoais (o tenant
 * B "Município E2E Isolamento 11729" não tem famílias; o CA15 também fica provado pelo Pest CT18).
 *
 * Massa: `E2EBenefitGrants11731Seeder` (reaplicar antes da rodada). Credenciais só por variável de ambiente; nenhum
 * CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava prints e os JSON 404 em
 * `e2e/reports/11731-solicitacao-concessao-beneficio-municipal-acceptance/screenshots/`.
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:8000";
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(
  __dirname,
  "../../../../e2e/reports/11731-solicitacao-concessao-beneficio-municipal-acceptance/screenshots",
);
const id = (n: number) => `00000000-0000-4000-8000-000011731${String(n).padStart(3, "0")}`;
const FAMILY = id(4);
const SENSITIVE = id(111);
const CRAS_GRANT = id(112);
const SENSITIVE_NAME = "Auxílio-aluguel mulher vítima de violência E2E 11731";
const CRAS_BENEFIT_NAME = "Cesta básica E2E 11731";
const UNKNOWN_FAMILY = "00000000-0000-4000-8000-000011731999";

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

const tid = (page: Page, testId: string) => page.locator(`[data-testid="${testId}"]:visible`);

async function openBenefits(page: Page): Promise<void> {
  await page.goto(`/app/cadastros/familias/${FAMILY}?tab=beneficios`);
  await dismissPlatformUpdates(page);
  await expect(tid(page, "benefit-request-register-action").first()).toBeVisible({ timeout: 15_000 });
  await expect(tid(page, `benefit-request-${CRAS_GRANT}`).first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(700);
}

async function loginPage(browser: import("@playwright/test").Browser, cpfVar: string, pwdVar: string): Promise<Page> {
  const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
  await page.goto("/auth/login");
  await loginAsTenantUser(page, credential(cpfVar), credential(pwdVar), { tenantUuid: TENANT_UUID });
  await dismissPlatformUpdates(page);
  return page;
}

test.describe("HU #11731 — benefício sensível e isolamento", () => {
  test("CA13 — técnico de outra unidade (CRAS Centro): não vê o registro sensível nem o nome do benefício (a evidência é a ausência)", async ({
    page,
  }) => {
    const index = page.waitForResponse(
      (r) => r.url().includes(`/families/${FAMILY}/benefit-requests`) && !r.url().includes("options") && r.request().method() === "GET",
    );
    await openBenefits(page);
    const body = JSON.stringify(await (await index).json());
    expect(body).not.toContain(SENSITIVE);
    expect(body).not.toContain(SENSITIVE_NAME);
    expect(body).toContain(CRAS_GRANT);

    await expect(page.locator(`[data-testid="benefit-request-${SENSITIVE}"]`)).toHaveCount(0);
    await expect(page.getByText(SENSITIVE_NAME)).toHaveCount(0);
    await expect(page.getByText(/mulher vítima de violência/i)).toHaveCount(0);
    await expect(tid(page, `benefit-request-${CRAS_GRANT}`).first()).toContainText(CRAS_BENEFIT_NAME);
    await shot(page, "CA13-cras-sem-o-registro");

    const show = await apiGet(page, `/families/${FAMILY}/benefit-requests/${SENSITIVE}`);
    expect(show.status(), "show do sensível para o CRAS").toBe(404);
    const showBody = await show.json().catch(() => ({}));
    expect(JSON.stringify(showBody)).not.toContain(SENSITIVE_NAME);
    await saveJson("CA13-cras-show-404", show.status(), showBody);
  });

  test("CA15 — família de outro tenant ou inexistente: 404 sem dados pessoais", async ({ page }) => {
    await page.goto("/app");
    await dismissPlatformUpdates(page);
    const list = await apiGet(page, `/families/${UNKNOWN_FAMILY}/benefit-requests`);
    expect(list.status()).toBe(404);
    const body = await list.json().catch(() => ({}));
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/\d{11}/);
    expect(text).not.toContain("E2E 11731");
    await saveJson("CA15-familia-de-outro-tenant-404", list.status(), body);

    const crossFamily = await apiGet(page, `/families/${id(1)}/benefit-requests/${CRAS_GRANT}`);
    expect(crossFamily.status(), "registro de outra família pela rota de F1").toBe(404);
  });

  test("CA13 — técnico do CREAS (unidade que registrou e acompanha) vê o registro sensível", async ({ browser }) => {
    const creas = await loginPage(browser, "E2E_CLIENT_CREAS_OPERADOR_CPF", "E2E_CLIENT_CREAS_OPERADOR_PASSWORD");
    try {
      await creas.goto(`/app/cadastros/familias/${FAMILY}?tab=beneficios`);
      await dismissPlatformUpdates(creas);
      const row = tid(creas, `benefit-request-${SENSITIVE}`).first();
      await expect(row).toBeVisible({ timeout: 15_000 });
      await expect(row).toContainText(SENSITIVE_NAME);
      await shot(creas, "CA13-creas-ve-o-registro");
      const show = await apiGet(creas, `/families/${FAMILY}/benefit-requests/${SENSITIVE}`);
      expect(show.status()).toBe(200);
    } finally {
      await creas.close();
    }
  });

  test("CA13 — Master vê o registro sensível", async ({ browser }) => {
    const master = await loginPage(browser, "E2E_CLIENT_MASTER_CPF", "E2E_CLIENT_MASTER_PASSWORD");
    try {
      await master.goto(`/app/cadastros/familias/${FAMILY}?tab=beneficios`);
      await dismissPlatformUpdates(master);
      const row = tid(master, `benefit-request-${SENSITIVE}`).first();
      await expect(row).toBeVisible({ timeout: 15_000 });
      await expect(row).toContainText(SENSITIVE_NAME);
      await expect(tid(master, `benefit-request-${CRAS_GRANT}`).first()).toBeVisible();
      await shot(master, "CA13-master-ve-o-registro");
      const show = await apiGet(master, `/families/${FAMILY}/benefit-requests/${SENSITIVE}`);
      expect(show.status()).toBe(200);
    } finally {
      await master.close();
    }
  });
});
