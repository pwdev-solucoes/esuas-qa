import fs from "node:fs";
import path from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11728 — o município vê o resultado da análise feita no Painel Global (client). Spec MANUAL, project
 * `chromium-tenant`, 1 login (Master do município E2E, `E2E_CLIENT_MASTER_CPF`/`_PASSWORD`):
 *  - CA03 (lado do município): a …11728002 aparece "Recusada" com o motivo; a …11728001 "Aprovada" com a data da
 *    análise; nenhum nome de analista na tela nem no payload (a resposta da lista não traz `reviewed_by`);
 *  - CA10: o client não tem análise — nenhum item de menu nem rota; uma rota de análise digitada cai no 404
 *    (a evidência é a ausência).
 * Pré-condição: rodar DEPOIS da spec admin `analisar-solicitacao-beneficio-11728.spec.ts` (que aprova a …001 e recusa
 * a …002), sem reaplicar o `E2EBenefitRequestReview11728Seeder` entre as duas. Credenciais só do ambiente; nenhum CPF,
 * senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava os prints em
 * `e2e/reports/11728-analisar-solicitacao-beneficio-municipal-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const uuid = (n: number): string => `00000000-0000-4000-8000-000011728${String(n).padStart(3, "0")}`;
const MORADIA = uuid(1);
const BPC = uuid(2);
const LIST = "/app/cadastros/beneficios/solicitacoes";
const REASON = "Já existe benefício nacional equivalente";

const SHOTS = path.resolve(
  __dirname,
  "../../../../e2e/reports/11728-analisar-solicitacao-beneficio-municipal-acceptance/screenshots",
);

let context: BrowserContext;
let page: Page;

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 } });
test.describe.configure({ mode: "serial" });

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

async function shot(name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

/** Linha cujo nome é exatamente `name` (a massa da #11727 tem nomes com sufixo, ex.: "… E2E 11727"). */
function rowNamed(name: string) {
  return page
    .getByTestId("benefit-request-row")
    .filter({ has: page.getByTestId("benefit-request-name").getByText(name, { exact: true }) });
}

async function open(url: string): Promise<void> {
  await page.goto(url);
  await dismissPlatformUpdates(page);
}

test.describe("HU #11728 — resultado da análise visto pelo município (client)", () => {
  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 1000 } });
    page = await context.newPage();
    await page.goto("/auth/login");
    await loginAsTenantUser(page, credential("E2E_CLIENT_MASTER_CPF"), credential("E2E_CLIENT_MASTER_PASSWORD"), {
      tenantUuid: TENANT_UUID,
    });
    await dismissPlatformUpdates(page);
    await expect(page).toHaveURL(/\/app/);
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test("CA03 — a lista mostra a recusada com o motivo e a aprovada com a data, sem nome de analista", async () => {
    const listResponse = page.waitForResponse(
      (r) => /\/api\/client\/benefit-requests(\?|$)/.test(r.url()) && r.request().method() === "GET",
    );
    await open(LIST);
    const payload = JSON.stringify(await (await listResponse).json());
    expect(payload, "a lista do município não expõe quem analisou").not.toContain("reviewed_by");

    const rejected = rowNamed("BPC municipal E2E");
    await expect(rejected.getByTestId("benefit-request-status")).toHaveText("Recusada");
    await expect(rejected.getByTestId("benefit-request-reason")).toContainText(REASON);

    const approved = rowNamed("Auxílio-moradia E2E");
    await expect(approved.getByTestId("benefit-request-status")).toHaveText("Aprovada");
    await expect(approved.locator("td").last()).toHaveText(/\d{2}\/\d{2}\/\d{4}/);

    await expect(page.getByRole("columnheader", { name: /analista|analisad[ao] por/i })).toHaveCount(0);
    await shot("CA03-municipio-recusada-e-aprovada");

    await open(`${LIST}/${BPC}`);
    await expect(page.getByTestId("benefit-request-rejection")).toContainText(REASON);
    await expect(page.getByText(/analisad[ao] por|analista/i)).toHaveCount(0);
    await shot("CA03-municipio-detalhe-recusada");

    await open(`${LIST}/${MORADIA}`);
    await expect(page.getByTestId("benefit-request-status")).toHaveText("Aprovada");
    await expect(page.getByTestId("benefit-request-detail-page")).toContainText(/Analisada em\s*\d{2}\/\d{2}\/\d{4}/);
  });

  test("CA10 — o client não tem análise: nenhum menu e a rota digitada cai no 404 (ausência)", async () => {
    await open("/app");
    const nav = page.locator("nav, aside");
    await expect(nav.getByRole("link", { name: /analis/i })).toHaveCount(0);
    await expect(page.locator('a[href*="analise"], a[href*="review"]')).toHaveCount(0);
    await shot("CA10-menu-sem-analise");

    await open("/app/cadastros/beneficios/analise-de-solicitacoes");
    await expect(page.getByRole("heading", { name: "Página não encontrada" })).toBeVisible();
    await open("/app/benefit-requests");
    await expect(page.getByRole("heading", { name: "Página não encontrada" })).toBeVisible();
    await shot("CA10-rota-de-analise-404");
  });
});
