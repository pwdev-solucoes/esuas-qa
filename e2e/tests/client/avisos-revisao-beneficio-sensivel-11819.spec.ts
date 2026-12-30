import fs from "node:fs";
import path from "node:path";
import { expect, type Browser, type Locator, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11819 — CA11: benefício sensível nos avisos de revisão. Spec MANUAL no project `chromium-tenant`, duas sessões
 * sequenciais (`throttle:6,1` do login: um login por sessão), nas famílias Prado (…11819008) e Prado-B (…11819009),
 * referenciadas no CRAS Centro, cada uma com uma concessão SENSÍVEL registrada pelo CREAS que termina em ~29 dias; a
 * Prado-B tem também o BPC com revisão próxima (não sensível):
 *
 * 1) Técnico do CRAS Centro (`E2E_CLIENT_OPERADOR_*`, sem acompanhamento vigente): na Prado nenhum aviso, selo nem
 *    painel; na Prado-B o selo diz "Benefícios a revisar: 1" (só o BPC) e o sensível não aparece (a evidência é a ausência);
 * 2) Master (`E2E_CLIENT_MASTER_*`): o aviso do sensível aparece; Prado-B "Benefícios a revisar: 2".
 *
 * Massa: `E2EBenefitReviewWarnings11819Seeder` (nada é gravado aqui). Credenciais só por variável de ambiente; nenhum
 * CPF, senha ou nome real. Com CAPTURE_EVIDENCE=1 grava prints em
 * `e2e/reports/11819-avisos-revisao-beneficio-acceptance/screenshots/`.
 */

const BASE = process.env.CLIENT_BASE_URL;
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11819-avisos-revisao-beneficio-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011819${String(n).padStart(3, "0")}`;
const [PRADO, PRADO_B] = [id(8), id(9)];
const SENSITIVE_NAME = "Auxílio sensível E2E 11819";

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

const badge = (page: Page): Locator => page.locator('[data-testid="cover-benefit-reviews"]');
const panel = (page: Page): Locator => page.locator('[data-testid="benefit-review-panel"]:visible');

/** Abre a seção Benefícios e devolve o JSON dos avisos. */
async function open(page: Page, family: string): Promise<string> {
  const warnings = page.waitForResponse(
    (r) => r.url().includes(`/families/${family}/benefit-reviews/warnings`) && r.request().method() === "GET",
  );
  await page.goto(`/app/cadastros/familias/${family}?tab=beneficios`);
  await dismissPlatformUpdates(page);
  const res = await warnings;
  expect(res.status()).toBe(200);
  await expect(page.locator('[data-testid="family-record-cover"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-testid="benefit-request-block"]:visible')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1_000);
  return JSON.stringify(await res.json());
}

test.describe("HU #11819 — CA11: benefício sensível nos avisos de revisão", () => {
  test.skip(!BASE, "Defina CLIENT_BASE_URL no ambiente do E2E.");

  test("CRAS Centro — não vê nem conta o sensível registrado pelo CREAS", async ({ browser }) => {
    const cras = await loginPage(browser, "E2E_CLIENT_OPERADOR_CPF", "E2E_CLIENT_OPERADOR_PASSWORD");
    try {
      const prado = await open(cras, PRADO);
      expect(prado).not.toContain(SENSITIVE_NAME);
      expect(JSON.parse(prado).meta.total).toBe(0);
      await expect(badge(cras)).toHaveCount(0);
      await expect(panel(cras)).toHaveCount(0);
      await expect(cras.locator('[data-testid="benefit-review-warning"]')).toHaveCount(0);
      await expect(cras.getByText(SENSITIVE_NAME)).toHaveCount(0);
      await shot(cras, "CA11-cras-prado-sem-aviso");

      const pradoB = await open(cras, PRADO_B);
      expect(pradoB).not.toContain(SENSITIVE_NAME);
      expect(JSON.parse(pradoB).meta.total).toBe(1);
      await expect(badge(cras)).toHaveText(/Benefícios a revisar: 1/);
      const items = panel(cras).locator('[data-testid="benefit-review-panel-item"]');
      await expect(items).toHaveCount(1);
      await expect(items.first()).toHaveAttribute("data-type", "external_benefit");
      await expect(cras.getByText(SENSITIVE_NAME)).toHaveCount(0);
      expect((await panel(cras).innerText()).toLowerCase()).not.toMatch(/sensível|oculto|sem acesso/);
      await shot(cras, "CA11-cras-prado-b-selo-sem-sensivel");
    } finally {
      await cras.close();
    }
  });

  test("Master — vê o aviso do sensível e o conta", async ({ browser }) => {
    const master = await loginPage(browser, "E2E_CLIENT_MASTER_CPF", "E2E_CLIENT_MASTER_PASSWORD");
    try {
      const prado = await open(master, PRADO);
      expect(prado).toContain(SENSITIVE_NAME);
      await expect(badge(master)).toHaveText(/Benefícios a revisar: 1/);
      await expect(panel(master)).toContainText(`Revisar se a família ainda atende aos critérios de ${SENSITIVE_NAME}`);
      await expect(panel(master)).toContainText("concessão termina em");
      await shot(master, "CA11-master-prado-com-aviso");

      await open(master, PRADO_B);
      await expect(badge(master)).toHaveText(/Benefícios a revisar: 2/);
      await expect(panel(master).locator('[data-testid="benefit-review-panel-item"]')).toHaveCount(2);
      await expect(panel(master)).toContainText(SENSITIVE_NAME);
      await shot(master, "CA11-master-prado-b-selo-2");
    } finally {
      await master.close();
    }
  });
});
