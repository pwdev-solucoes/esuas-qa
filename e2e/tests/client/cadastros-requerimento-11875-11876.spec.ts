import fs from "node:fs";
import path from "node:path";
import { expect, type APIResponse, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11875 (conselho profissional) e HU #11876 (secretaria da organização). Spec MANUAL no project `chromium-tenant`.
 *
 * Complementa os cenários E2E-084/E2E-085 com o que eles não cobrem: o profissional salvo sem conselho (#11875 CA02),
 * a secretaria vazia salva normalmente (#11876 CA03) e o PUT do Operador respondendo 403 (#11876 CA02).
 *
 * Sessões: a herdada do `chromium-tenant` (Operador, `E2E_CLIENT_OPERADOR_*`) e o Master (`E2E_CLIENT_MASTER_*`).
 * Massa: `E2EBenefitRequirement11877Seeder` (profissional …11875001 sem conselho). Ao final o Master repõe a secretaria
 * "Secretaria Municipal de Assistência Social"/"SEMAS", de que o E2E-087 depende. Credenciais só por variável de
 * ambiente. Com CAPTURE_EVIDENCE=1 grava prints em `e2e/reports/11875-conselho-profissional-acceptance/screenshots/`
 * e `e2e/reports/11876-secretaria-organizacao-acceptance/screenshots/`.
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:8000";
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const REPORTS = path.resolve(__dirname, "../../../../e2e/reports");
const PROFESSIONAL = "00000000-0000-4000-8000-000011875001";
const COUNCIL = "CRESS 16ª Região";
const SECRETARIAT = "Secretaria Municipal de Assistência Social";
const ACRONYM = "SEMAS";

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
test.describe.configure({ mode: "serial" });

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

async function shot(page: Page, dossier: string, name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  const dir = path.join(REPORTS, dossier, "screenshots");
  await fs.promises.mkdir(dir, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

async function apiPut(page: Page, url: string, data: Record<string, unknown>): Promise<APIResponse> {
  const cookies = await page.context().cookies();
  const xsrf = decodeURIComponent(cookies.find((c) => c.name === "XSRF-TOKEN")?.value ?? "");
  const token = await page.evaluate(() => window.localStorage.getItem("app-token"));
  return page.context().request.put(`${API_BASE}/api/client${url}`, {
    data,
    headers: {
      Accept: "application/json",
      Origin: BASE!,
      Referer: `${BASE}/app`,
      "X-Requested-With": "XMLHttpRequest",
      "X-Tenant-UUID": TENANT_UUID,
      "X-XSRF-TOKEN": xsrf,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

const tid = (page: Page, testId: string) => page.locator(`[data-testid="${testId}"]:visible`);

async function openEdit(page: Page): Promise<void> {
  await page.goto(`/app/cadastros/profissionais-municipais/${PROFESSIONAL}/editar`);
  await dismissPlatformUpdates(page);
  await expect(tid(page, "professional-council")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500);
}

async function openSettings(page: Page): Promise<void> {
  await page.goto("/app/configuracoes?tab=cadastral");
  await dismissPlatformUpdates(page);
  await expect(tid(page, "tenant-secretariat")).toBeVisible({ timeout: 15_000 });
}

async function saveSecretariat(page: Page, name: string, acronym: string): Promise<void> {
  await tid(page, "secretariat-name").fill(name);
  await tid(page, "secretariat-acronym").fill(acronym);
  await tid(page, "secretariat-save").click();
  await expect(page.getByText("Secretaria da organização atualizada.").first()).toBeVisible({ timeout: 10_000 });
}

test.describe("HU #11876 — Operador só lê a secretaria", () => {
  test("CA02 — vê a secretaria sem campos de edição e o PUT tenant-settings responde 403", async ({ page }) => {
    await openSettings(page);
    await expect(tid(page, "secretariat-read")).toBeVisible();
    await expect(page.locator('[data-testid="tenant-secretariat-form"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="secretariat-save"]')).toHaveCount(0);
    await shot(page, "11876-secretaria-organizacao-acceptance", "CA02-operador-somente-leitura");

    const res = await apiPut(page, "/tenant-settings", { social_assistance_secretariat_name: "Tentativa do Operador" });
    expect(res.status()).toBe(403);
  });
});

test.describe("HU #11875/#11876 — Master", () => {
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

  test("#11875 CA02 — profissional sem conselho e sem número é salvo normalmente", async () => {
    await openEdit(page);
    await tid(page, "professional-council").fill("");
    await tid(page, "professional-council-number").fill("");
    await page.locator('form button[type="submit"]').click();
    // A URL de edição já casa com a da lista: espera a confirmação do salvamento antes de conferir a saída.
    await expect(page.getByText("Profissional atualizado com sucesso.")).toBeVisible({ timeout: 15_000 });
    await expect(page).not.toHaveURL(/\/editar/);
    await shot(page, "11875-conselho-profissional-acceptance", "CA02-salvo-sem-conselho");
  });

  test("#11875 CA03 — conselho sem número é recusado", async () => {
    await openEdit(page);
    await tid(page, "professional-council").fill(COUNCIL);
    await tid(page, "professional-council-number").fill("");
    await page.locator('form button[type="submit"]').click();
    await expect(tid(page, "professional-council-number-error")).toContainText("Informe o número de registro no conselho.");
    await expect(page).toHaveURL(new RegExp(`${PROFESSIONAL}/editar`));
    await shot(page, "11875-conselho-profissional-acceptance", "CA03-conselho-sem-numero");
  });

  test("#11875 CA01 — conselho e número aparecem no detalhe", async () => {
    await openEdit(page);
    await tid(page, "professional-council").fill(COUNCIL);
    await tid(page, "professional-council-number").fill("1234");
    await page.locator('form button[type="submit"]').click();
    await expect(page.getByText("Profissional atualizado com sucesso.")).toBeVisible({ timeout: 15_000 });
    await page.goto(`/app/cadastros/profissionais-municipais/${PROFESSIONAL}`);
    await dismissPlatformUpdates(page);
    await expect(tid(page, "professional-council-registration")).toContainText(`${COUNCIL} nº 1234`, { timeout: 15_000 });
    await shot(page, "11875-conselho-profissional-acceptance", "CA01-conselho-no-detalhe");
  });

  test("#11876 CA03 — secretaria vazia é salva normalmente", async () => {
    await openSettings(page);
    await saveSecretariat(page, "", "");
    await shot(page, "11876-secretaria-organizacao-acceptance", "CA03-secretaria-vazia-salva");
  });

  test("#11876 CA01 — Master grava a secretaria e a sigla (e repõe a massa do E2E-087)", async () => {
    await openSettings(page);
    await saveSecretariat(page, SECRETARIAT, ACRONYM);
    await expect(tid(page, "secretariat-acronym")).toHaveValue(ACRONYM);
    await shot(page, "11876-secretaria-organizacao-acceptance", "CA01-secretaria-gravada");
  });
});
