import fs from "node:fs";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11870 (US-VIS-03) — impressão do roteiro e a sua auditoria. Spec MANUAL no project `chromium-tenant`.
 *
 * 1) Maria (`E2E_CLIENT_HOME_VISITS_*`) abre o roteiro de hoje da massa (…11868201: duas paradas localizadas e uma
 *    família sem localização), clica em "Imprimir": a página de impressão registra o `POST print` e chama
 *    `window.print()` (substituído por um contador — o diálogo nativo não abre no headless).
 * 2) Master (`E2E_CLIENT_MASTER_*`) anota o id mais recente da auditoria ANTES e exige uma linha nova DEPOIS; vê o registro `home_visit.route_printed` ("Roteiro impresso", módulo "Visitas
 *    domiciliares", registro "Roteiro de visitas") na Auditoria da organização.
 *
 * Massa: `E2EHomeVisitsSeeder` (reaplicar antes da rodada). Dois logins (throttle `6,1`); 65 s entre arquivos.
 * Credenciais só por variável de ambiente; nenhum CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava prints em
 * `qa/e2e/reports/11870-roteiro-visitas-acceptance/screenshots/` (ou em `E2E_EVIDENCE_DIR`, se definida).
 */

const BASE = process.env.CLIENT_BASE_URL;
// Dentro do submódulo `qa/` por padrão; `E2E_EVIDENCE_DIR` redireciona.
const SHOTS = path.resolve(
  process.env.E2E_EVIDENCE_DIR ?? path.join(__dirname, "../../reports"),
  "11870-roteiro-visitas-acceptance/screenshots",
);
const ROUTE_UUID = "00000000-0000-4000-8000-000011868201";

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

/**
 * Maior `id` de auditoria do módulo "Visitas domiciliares" na primeira página da Auditoria (0 se não houver). Serve
 * para provar que a impressão DESTA rodada gerou uma linha nova — uma linha de rodada anterior não basta.
 */
async function latestVisitsAuditId(page: Page): Promise<number> {
  const listed = page.waitForResponse(
    (r) => /\/client\/tenant-audits(\?|$)/.test(r.url()) && r.request().method() === "GET",
    { timeout: 20_000 },
  );
  await page.goto("/app/auditoria");
  await dismissPlatformUpdates(page);
  const body = (await (await listed).json()) as { data?: Array<{ id: number; module_label?: string | null }> };
  const ids = (body.data ?? []).filter((i) => i.module_label === "Visitas domiciliares").map((i) => i.id);
  return ids.length > 0 ? Math.max(...ids) : 0;
}

test("Maria imprime o roteiro de hoje e o Master vê a impressão na auditoria (CA #11870)", async ({ page }) => {
  test.setTimeout(150_000);

  await page.addInitScript(() => {
    const w = window as unknown as { __printCalls: number; print: () => void };
    w.__printCalls = 0;
    w.print = () => {
      w.__printCalls += 1;
    };
  });

  // Linha mais recente de auditoria ANTES da impressão (Master).
  await loginAsTenantUser(page, credential("E2E_CLIENT_MASTER_CPF"), credential("E2E_CLIENT_MASTER_PASSWORD"));
  await dismissPlatformUpdates(page);
  const auditIdBefore = await latestVisitsAuditId(page);

  await loginAsTenantUser(page, credential("E2E_CLIENT_HOME_VISITS_CPF"), credential("E2E_CLIENT_HOME_VISITS_PASSWORD"));
  await dismissPlatformUpdates(page);

  await page.goto(`/app/visitas/roteiros/${ROUTE_UUID}`);
  await dismissPlatformUpdates(page);
  await expect(page.getByTestId("route-stop-1")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("route-stop-2")).toBeVisible();
  await expect(page.getByTestId("route-unlocated")).toBeVisible();
  await shot(page, "impressao-01-roteiro-de-hoje");

  const printed = page.waitForResponse(
    (r) => r.url().includes(`/home-visit-routes/${ROUTE_UUID}/print`) && r.request().method() === "POST",
    { timeout: 15_000 },
  );
  await page.getByTestId("home-visit-route-print").click();
  expect((await printed).status()).toBe(200);
  await page.waitForURL(new RegExp(`/app/visitas/roteiros/${ROUTE_UUID}/imprimir`));
  await expect(page.getByTestId("home-visit-route-print-page")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __printCalls: number }).__printCalls), { timeout: 15_000 })
    .toBeGreaterThanOrEqual(1);
  await expect(
    page.getByTestId("home-visit-route-print-page").getByTestId("route-stop-1").getByTestId("route-stop-number"),
  ).toHaveText("1");
  await shot(page, "impressao-02-pagina-de-impressao");

  // Auditoria da organização (Master): a impressão desta rodada gerou uma linha NOVA (id maior que o anterior).
  await loginAsTenantUser(page, credential("E2E_CLIENT_MASTER_CPF"), credential("E2E_CLIENT_MASTER_PASSWORD"));
  await dismissPlatformUpdates(page);
  const auditIdAfter = await latestVisitsAuditId(page);
  expect(auditIdAfter).toBeGreaterThan(auditIdBefore);
  await expect(page.getByTestId("tenant-audit-table")).toBeVisible({ timeout: 20_000 });
  const row = page
    .getByTestId("tenant-audit-row")
    .filter({ hasText: "Visitas domiciliares" })
    .filter({ hasText: "Roteiro de visitas" })
    .first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await shot(page, "impressao-03-auditoria-master");
});
