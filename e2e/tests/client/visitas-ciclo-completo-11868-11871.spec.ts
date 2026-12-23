import fs from "node:fs";
import path from "node:path";
import { expect, type APIResponse, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * Épico HU-VIS (#11868–#11871) — ciclo completo da visita domiciliar. Spec MANUAL no project `chromium-tenant`.
 *
 * Maria (`E2E_CLIENT_HOME_VISITS_*`, Operador com family_viewer e geo_panel_viewer, lotada no "E2E CRAS Visitas
 * 11868") faz, numa sessão só: consulta do mapa (extrema pobreza) → envio para a fila (#11869) → fila filtrada pelo
 * lote → seleção de um item do lote → roteiro (#11870) → "Registrar visita" na parada → atendimento do tipo 7 no
 * prontuário (#11871) → o item fica "Realizada" (`done`) e sai da fila aberta (#11868).
 *
 * Massa: `E2EHomeVisitsSeeder` (reaplicar antes da rodada: o lote só traz as famílias ainda fora da fila, …11868001 e
 * …11868012). Um login (throttle `6,1`); 65 s entre arquivos de spec. Credenciais só por variável de ambiente; nenhum
 * CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava prints em
 * `qa/e2e/reports/11871-visita-feita-acceptance/screenshots/` (ou em `E2E_EVIDENCE_DIR`, se definida).
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:8090";
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
// Dentro do submódulo `qa/` por padrão; `E2E_EVIDENCE_DIR` redireciona.
const SHOTS = path.resolve(
  process.env.E2E_EVIDENCE_DIR ?? path.join(__dirname, "../../reports"),
  "11871-visita-feita-acceptance/screenshots",
);
const BATCH_FAMILIES = ["00000000-0000-4000-8000-000011868001", "00000000-0000-4000-8000-000011868012"];

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
test.describe.configure({ mode: "serial" });

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

/**
 * Data local `YYYY-MM-DD` (o input de data do formulário). O servidor valida "data futura" pelo fuso da
 * organização: a visita usa ONTEM (`isoDate(-1)`), que nunca é futura em nenhum fuso do runner.
 */
function isoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function api(page: Page, url: string): Promise<APIResponse> {
  const cookies = await page.context().cookies();
  const xsrf = decodeURIComponent(cookies.find((c) => c.name === "XSRF-TOKEN")?.value ?? "");
  return page.context().request.fetch(`${API_BASE}/api/client${url}`, {
    method: "GET",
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

async function goto(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await dismissPlatformUpdates(page);
}

test("ciclo completo: mapa → lote → roteiro → visita feita → item realizado (CA #11868–#11871)", async ({ page }) => {
  test.setTimeout(180_000);
  await loginAsTenantUser(page, credential("E2E_CLIENT_HOME_VISITS_CPF"), credential("E2E_CLIENT_HOME_VISITS_PASSWORD"));
  await dismissPlatformUpdates(page);

  // 1) Consulta do mapa e envio para a fila (#11869).
  await goto(page, "/app/georreferenciamento");
  await page.getByTestId("geo-search-open").click({ timeout: 20_000 });
  await page.getByTestId("geo-search-vuln-extreme_poverty").click();
  await page.getByTestId("geo-search-run").click();
  await expect(page.getByTestId("geo-search-results")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("geo-search-apply").click();
  await expect(page.getByTestId("geo-active-filters")).toBeVisible({ timeout: 10_000 });
  await page.getByTestId("geo-send-to-visits").click();
  await expect(page.getByTestId("send-to-visit-queue-sheet")).toBeVisible();
  await page.getByTestId("send-to-visit-queue-unit").click();
  await page.getByRole("option", { name: "E2E CRAS Visitas 11868" }).click();
  await page.getByTestId("send-to-visit-queue-submit").click();
  await expect(page.getByTestId("send-to-visit-queue-result")).toContainText(
    // a consulta envia todas as famílias do recorte; só as que ainda estavam fora da fila entram
    new RegExp(`\\b${BATCH_FAMILIES.length} de \\d+ famílias entraram`),
    { timeout: 15_000 },
  );
  await shot(page, "ciclo-01-lote-enviado");
  await page.getByTestId("send-to-visit-queue-link").click();

  // 2) Fila filtrada pelo lote (#11868/#11869): só as famílias que entraram agora.
  await page.waitForURL(/\/app\/visitas\?.*batch=/);
  await expect(page.getByTestId("home-visit-batch-criteria")).toContainText("Critério:", { timeout: 15_000 });
  const rows = page.locator('[data-testid^="home-visit-row-"]');
  await expect(rows).toHaveCount(BATCH_FAMILIES.length, { timeout: 15_000 });
  const itemUuid = ((await rows.first().getAttribute("data-testid")) ?? "").replace("home-visit-row-", "");
  expect(itemUuid).toMatch(/^[0-9a-f-]{36}$/);
  await shot(page, "ciclo-02-fila-do-lote");

  // 3) Roteiro com o item (#11870).
  await page.getByTestId(`home-visit-select-${itemUuid}`).click();
  await page.getByTestId("home-visit-build-route").click();
  await expect(page.getByTestId("build-route-sheet")).toBeVisible();
  await page.getByTestId("build-route-date").fill(isoDate(1));
  await page.getByTestId("build-route-unit").click();
  await page.getByRole("option", { name: "E2E CRAS Visitas 11868" }).click();
  await page.waitForTimeout(1500);
  await page.getByTestId("build-route-responsible").click();
  await page.getByRole("option", { name: /Maria Visitas 11868/ }).click();
  await page.getByTestId("build-route-submit").click();
  await page.waitForURL(/\/app\/visitas\/roteiros\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  await expect(page.getByTestId("route-stop-1")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("home-visit-route-status")).toContainText("Cálculo de rota indisponível nesta organização.");
  await shot(page, "ciclo-03-roteiro");

  // 4) Visita feita pela parada do roteiro → atendimento do tipo 7 (#11871).
  await page.getByTestId("route-stop-register-visit-1").click();
  await page.waitForURL(/\/app\/cadastros\/familias\//, { timeout: 20_000 });
  await expect(page.getByTestId("attendance-home-visit-hint")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("attendance-form-date").fill(isoDate(-1));
  await page.getByTestId("attendance-people-list").locator('input[type="checkbox"]').first().click();
  await page.getByTestId("attendance-form-description").fill("Visita domiciliar do ciclo completo E2E.");
  // O tipo 7 só é resolvido quando as opções da NOVA data voltam (a data troca reconsulta as
  // opções): sem esperar, o submit sai antes e a tela recusa com "Escolha o tipo de atendimento".
  await expect(page.getByTestId("attendance-form-type")).toContainText(/^\s*7\b/, { timeout: 15_000 });
  await shot(page, "ciclo-04-formulario-visita");
  await page.getByTestId("attendance-form-submit").click();
  await expect(page.locator("body")).toContainText("Visita registrada e item da fila concluído.", { timeout: 15_000 });
  await expect(page.getByTestId("attendance-history")).toContainText("Visita domiciliar", { timeout: 15_000 });
  await shot(page, "ciclo-05-visita-registrada");

  // 5) O item ficou realizado, ligado ao atendimento, e saiu da fila aberta.
  const res = await api(page, `/home-visits/${itemUuid}`);
  expect(res.status()).toBe(200);
  const item = (await res.json()).data;
  expect(item.status).toBe("done");
  expect(item.attendance?.uuid).toBeTruthy();

  await goto(page, "/app/visitas");
  await expect(page.getByTestId("home-visit-queue-table")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId(`home-visit-row-${itemUuid}`)).toHaveCount(0);
  await shot(page, "ciclo-06-fila-sem-o-item");
});
