import fs from "node:fs";
import path from "node:path";
import { expect, type Browser, type Locator, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11818 — CA09: benefício sensível na sugestão. Spec MANUAL no project `chromium-tenant`, três sessões sequenciais
 * (`throttle:6,1` do login: um login por sessão), todas na família Costa (…11818004), referenciada no CRAS Centro e com
 * PAEFI vigente no CREAS:
 *
 * 1) Técnico do CRAS Centro (`E2E_CLIENT_OPERADOR_*`, unidade sem acompanhamento vigente): o "Auxílio sensível E2E 11818"
 *    NÃO aparece, nem no JSON, sem nenhum sinal de item oculto (a evidência é a ausência);
 * 2) Técnico do CREAS (`E2E_CLIENT_CREAS_OPERADOR_*`, acompanhamento vigente): aparece;
 * 3) Master (`E2E_CLIENT_MASTER_*`): aparece.
 *
 * Massa: `E2EBenefitSuggestion11818Seeder`. Credenciais só por variável de ambiente; nenhum CPF, senha ou nome real aqui.
 * Com CAPTURE_EVIDENCE=1 grava prints em `e2e/reports/11818-sugestao-beneficios-acceptance/screenshots/`.
 */

const BASE = process.env.CLIENT_BASE_URL;
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11818-sugestao-beneficios-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011818${String(n).padStart(3, "0")}`;
const COSTA = id(4);
const SENSITIVE = id(15);
const SENSITIVE_NAME = "Auxílio sensível E2E 11818";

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

async function loginPage(browser: Browser, cpfVar: string, pwdVar: string): Promise<Page> {
  const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
  await page.goto("/auth/login");
  await loginAsTenantUser(page, credential(cpfVar), credential(pwdVar), { tenantUuid: TENANT_UUID });
  await dismissPlatformUpdates(page);
  return page;
}

const block = (page: Page): Locator => page.locator('[data-testid="benefit-suggestions-block"]:visible');
const items = (page: Page): Locator => block(page).locator('[data-testid="benefit-suggestion-item"]');

/** Abre a seção Benefícios da Costa e devolve o JSON da sugestão. */
async function openCosta(page: Page): Promise<string> {
  const response = page.waitForResponse(
    (r) => r.url().includes(`/families/${COSTA}/benefit-suggestions`) && r.request().method() === "GET",
  );
  await page.goto(`/app/cadastros/familias/${COSTA}?tab=beneficios`);
  await dismissPlatformUpdates(page);
  const res = await response;
  expect(res.status()).toBe(200);
  await expect(items(page).first()).toBeVisible({ timeout: 15_000 });
  return JSON.stringify(await res.json());
}

async function focus(page: Page, locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  await locator.evaluate((el) => el.scrollIntoView({ block: "center" }));
}

async function sees(page: Page, shotName: string): Promise<void> {
  const body = await openCosta(page);
  expect(body).toContain(SENSITIVE);
  const card = items(page).and(page.locator(`[data-benefit-uuid="${SENSITIVE}"]`));
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId("benefit-suggestion-name")).toHaveText(SENSITIVE_NAME);
  await expect(card.getByTestId("benefit-suggestion-result")).toHaveText("Pode ter acesso");
  await focus(page, card);
  await shot(page, shotName);
}

test.describe("HU #11818 — CA09: benefício sensível na sugestão", () => {
  test.skip(!BASE, "Defina CLIENT_BASE_URL no ambiente do E2E.");

  test("CRAS Centro (sem acompanhamento vigente) — o sensível não aparece, sem sinal de item oculto", async ({ browser }) => {
    const cras = await loginPage(browser, "E2E_CLIENT_OPERADOR_CPF", "E2E_CLIENT_OPERADOR_PASSWORD");
    try {
      const body = await openCosta(cras);
      expect(body).not.toContain(SENSITIVE);
      expect(body).not.toContain(SENSITIVE_NAME);
      expect(body).not.toMatch(/is_sensitive|hidden|ocult/i);
      await expect(block(cras).locator(`[data-benefit-uuid="${SENSITIVE}"]`)).toHaveCount(0);
      await expect(cras.getByText(SENSITIVE_NAME)).toHaveCount(0);
      const text = (await block(cras).innerText()).toLowerCase();
      expect(text).not.toMatch(/sensível|oculto|sem acesso/);
      // Os demais benefícios da massa continuam sugeridos ao CRAS (a lista não fica vazia).
      await expect(block(cras).locator(`[data-benefit-uuid="${id(14)}"]`)).toHaveCount(1);
      await focus(cras, items(cras).first());
      await shot(cras, "CA09-cras-sensivel-ausente");
    } finally {
      await cras.close();
    }
  });

  test("CREAS (acompanhamento vigente) — o sensível aparece", async ({ browser }) => {
    const creas = await loginPage(browser, "E2E_CLIENT_CREAS_OPERADOR_CPF", "E2E_CLIENT_CREAS_OPERADOR_PASSWORD");
    try {
      await sees(creas, "CA09-creas-sensivel-aparece");
    } finally {
      await creas.close();
    }
  });

  test("Master — o sensível aparece", async ({ browser }) => {
    const master = await loginPage(browser, "E2E_CLIENT_MASTER_CPF", "E2E_CLIENT_MASTER_PASSWORD");
    try {
      await sees(master, "CA09-master-sensivel-aparece");
    } finally {
      await master.close();
    }
  });
});
