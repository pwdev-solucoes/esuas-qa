import fs from "node:fs";
import path from "node:path";
import { expect, type Locator, type Page, type Response, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11733 — benefício acessado em outro órgão (bloco "Benefícios de outros órgãos" da aba Ingresso do prontuário).
 * Spec MANUAL no project `chromium-tenant`, 1 login do Master (`E2E_CLIENT_MASTER_CPF`/`_PASSWORD`), CA01–CA11 e
 * CA13–CA15 (o CA12, sensível, está em `beneficio-outro-orgao-sensivel-11733.spec.ts`). Massa:
 * `E2EExternalBenefits11733Seeder` (reaplicar antes de cada rodada; datas relativas a hoje). Nenhum CPF, senha ou nome
 * real aqui. Com CAPTURE_EVIDENCE=1 grava os prints em
 * `e2e/reports/11733-beneficio-outro-orgao-acceptance/screenshots/` (raiz do meta-repo).
 *
 * CA01/CA07 conferem o perfil BPC do 15.7 da unidade dedicada …11733090 no mês corrente (Santos e Oliveira são as
 * novas famílias do mês; o BPC da Oliveira encerrou no último dia do mês anterior e não conta).
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:8090";
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11733-beneficio-outro-orgao-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011733${String(n).padStart(3, "0")}`;
const UNIT = id(90);
const UNIT_NAME = "E2E CRAS Outro Órgão 11733";
const F = { santos: 1, lima: 2, oliveira: 3, costa: 4 } as const;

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
function monthStart(k: number): Date {
  const t = today();
  return new Date(t.getFullYear(), t.getMonth() - k, 1);
}
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const br = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

type BenefitOption = { uuid: string; name: string; code: string | null; has_competency_on_date: boolean };
type Options = { benefits: BenefitOption[]; referrals: { uuid: string; code: string | null }[] };

let page: Page;
let options: Options = { benefits: [], referrals: [] };

async function shot(name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

const tid = (testId: string): Locator => page.locator(`[data-testid="${testId}"]:visible`);
const card = (text: string | RegExp): Locator => tid("external-benefit-card").filter({ hasText: text });

async function openIntake(family: number): Promise<void> {
  await page.goto(`/app/cadastros/familias/${id(family)}?tab=ingresso`);
  await dismissPlatformUpdates(page);
  await expect(tid("external-benefits-block").first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(700);
}

async function choose(trigger: Locator, option: string | RegExp): Promise<void> {
  await trigger.click();
  await page.getByRole("option", { name: option }).first().click();
  await page.waitForTimeout(400);
}

async function readOptions(res: Response): Promise<Options> {
  const body = (await res.json()) as { data?: Options } & Options;
  const data = body.data ?? body;
  return { benefits: data.benefits ?? [], referrals: data.referrals ?? [] };
}

/** Abre o formulário (opções de hoje) e escolhe a unidade dedicada. Não envia. */
async function openForm(): Promise<void> {
  const loaded = page.waitForResponse((r) => r.url().includes("/external-benefits/options") && r.status() === 200);
  await tid("external-benefits-register-action").first().click();
  await expect(tid("external-benefit-form-sheet")).toBeVisible();
  options = await readOptions(await loaded);
  await page.waitForTimeout(1_000);
  await choose(tid("external-benefit-form-unit"), UNIT_NAME);
}

function benefitName(code: string): string {
  const found = options.benefits.find((b) => b.code === code);
  if (!found) throw new Error(`Benefício de código ${code} fora das opções — reaplique o E2EExternalBenefits11733Seeder.`);
  return found.name;
}

async function submitForm(): Promise<string> {
  const response = page.waitForResponse(
    (r) => /\/external-benefits$/.test(r.url()) && r.request().method() === "POST",
  );
  await tid("external-benefit-form-submit").click();
  const res = await response;
  expect(res.status()).toBe(201);
  await expect(tid("external-benefit-form-sheet")).toHaveCount(0);
  await page.waitForTimeout(700);
  return ((await res.json()) as { data: { uuid: string } }).data.uuid;
}

async function situation(target: Locator, transition: "receive" | "not_obtained" | "stop"): Promise<void> {
  await target.locator(`[data-testid="external-benefit-action-${transition}"]`).click();
  await expect(tid("external-benefit-situation-dialog")).toBeVisible();
}

async function confirmSituation(): Promise<void> {
  const response = page.waitForResponse((r) => r.url().includes("/external-benefits/") && r.request().method() === "POST");
  await tid("external-benefit-situation-confirm").click();
  expect((await response).status()).toBe(200);
  await expect(tid("external-benefit-situation-dialog")).toHaveCount(0);
  await page.waitForTimeout(700);
}

/** Perfil BPC das novas famílias da unidade dedicada na apuração do mês corrente (15.7). */
async function profileBpc(): Promise<string> {
  await page.goto("/app/prestacao-contas/apuracao-atendimentos");
  await page.waitForLoadState("networkidle");
  await dismissPlatformUpdates(page);
  await expect(page.getByTestId("follow-up-counters")).toBeVisible({ timeout: 20_000 });
  const value = page.getByTestId(`new-family-value-profile_bpc-${UNIT}`);
  await value.scrollIntoViewIfNeeded();
  await expect(value).toHaveText(/^\d+$/);
  return (await value.innerText()).trim();
}

async function xsrf(): Promise<string> {
  const cookie = (await page.context().cookies()).find((c) => c.name === "XSRF-TOKEN");
  return cookie ? decodeURIComponent(cookie.value) : "";
}

async function api(method: "get" | "put", url: string, data?: unknown) {
  return page.request[method](`${API_BASE}/api/client${url}`, {
    data,
    headers: {
      Accept: "application/json",
      Origin: BASE!,
      Referer: `${BASE}/app`,
      "X-Requested-With": "XMLHttpRequest",
      "X-Tenant-UUID": TENANT_UUID,
      "X-XSRF-TOKEN": await xsrf(),
    },
  });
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

test.describe("HU #11733 — benefício acessado em outro órgão (Master)", () => {
  test("CA10 — a escolha é feita no catálogo de benefícios; Programas Sociais não é mais oferecido", async () => {
    await openIntake(F.santos);
    await expect(page.locator('[data-testid="social-programs-block"]:visible')).toHaveCount(0);
    await expect(tid("external-benefits-block").first()).toContainText("Benefícios de outros órgãos");
    await tid("external-benefits-block").first().scrollIntoViewIfNeeded();
    await shot("ca10-bloco-novo");

    await openForm();
    await tid("external-benefit-form-benefit").click();
    await expect(page.getByRole("option", { name: /Tarifa Social E2E 11733/ })).toBeVisible();
    await shot("ca10-catalogo");
    await page.keyboard.press("Escape");

    const res = await api("put", `/families/${id(F.santos)}/social-programs`, { programs: [] });
    expect(res.status(), "PUT do bloco antigo").toBe(405);
    await page.keyboard.press("Escape");
  });

  test("CA09 — benefício concedido pelo município não é oferecido (a evidência é a ausência)", async () => {
    await openIntake(F.santos);
    await openForm();
    expect(options.benefits.map((b) => b.name)).not.toContain("Auxílio-moradia E2E 11733");
    await tid("external-benefit-form-benefit").click();
    await expect(page.getByRole("option", { name: /Cria E2E 11733/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /Auxílio-moradia E2E 11733/ })).toHaveCount(0);
    await shot("ca09-auxilio-moradia-ausente");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  });

  test("CA13 — sem competência na data: o benefício aparece desabilitado com a data", async () => {
    await openIntake(F.santos);
    await openForm();
    const item = options.benefits.find((b) => b.name === "Benefício sem competência E2E 11733");
    expect(item?.has_competency_on_date).toBe(false);
    await tid("external-benefit-form-benefit").click();
    const option = page.getByRole("option", { name: /Benefício sem competência E2E 11733/ });
    await expect(option).toBeVisible();
    await expect(option).toBeDisabled();
    await expect(option).toContainText(`sem competência vigente em ${br(today())}`);
    await shot("ca13-sem-competencia");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  });

  test("CA08 — Bolsa Família somente leitura, importado do CadÚnico (a evidência é a ausência de ação)", async () => {
    await openIntake(F.santos);
    const row = tid("social-program-pbf-row").first();
    await expect(row).toBeVisible();
    await expect(tid("external-benefits-pbf-value").first()).toHaveText("Recebe");
    await expect(tid("social-program-pbf-origin").first()).toContainText("Importado do CadÚnico");
    await expect(row.locator("button")).toHaveCount(0);
    await row.scrollIntoViewIfNeeded();
    await shot("ca08-bolsa-familia-leitura");

    await openForm();
    expect(options.benefits.some((b) => b.code === "bolsa_familia")).toBe(false);
    await tid("external-benefit-form-benefit").click();
    await expect(page.getByRole("option", { name: /Bolsa Família/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    // Família Costa: CadÚnico sem a informação ⇒ "Não informado".
    await openIntake(F.costa);
    await expect(tid("external-benefits-pbf-value").first()).toHaveText("Não informado");
    await tid("social-program-pbf-row").first().scrollIntoViewIfNeeded();
    await shot("ca08-bolsa-familia-nao-informado");
  });

  test("CA02 — benefício destinado a integrante: sem o integrante o registro não é salvo", async () => {
    await openIntake(F.santos);
    await openForm();
    await choose(tid("external-benefit-form-benefit"), /Pé-de-Meia E2E 11733/);
    await expect(tid("external-benefit-form-member-field")).toBeVisible();
    await tid("external-benefit-form-status-receives").check();
    await tid("external-benefit-form-submit").click();
    await expect(tid("external-benefit-form-member-error")).toHaveText("Informe o integrante beneficiário.");
    await expect(tid("external-benefit-form-sheet")).toBeVisible();
    await shot("ca02-integrante-obrigatorio");
    await page.keyboard.press("Escape");
  });

  test("CA03 — a lista de integrantes traz só os da família (a evidência é a ausência)", async () => {
    await openIntake(F.santos);
    await openForm();
    await choose(tid("external-benefit-form-benefit"), /Pé-de-Meia E2E 11733/);
    await tid("external-benefit-form-member").click();
    await expect(page.getByRole("option", { name: "Antônio E2E 11733" })).toBeVisible();
    await expect(page.getByRole("option", { name: /E2E Lima 11733/ })).toHaveCount(0);
    await expect(page.getByRole("option", { name: /E2E Oliveira 11733/ })).toHaveCount(0);
    await shot("ca03-integrantes-da-familia");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  });

  test("CA04 — benefício da família: registrado sem integrante", async () => {
    await openIntake(F.santos);
    await openForm();
    await choose(tid("external-benefit-form-benefit"), /Tarifa Social E2E 11733/);
    await expect(tid("external-benefit-form-member-field")).toHaveCount(0);
    await tid("external-benefit-form-status-receives").check();
    await submitForm();
    const tarifa = card("Tarifa Social E2E 11733");
    await expect(tarifa.locator('[data-testid="external-benefit-status"]')).toHaveText("Recebe");
    await expect(tarifa.locator('[data-testid="external-benefit-recipient"]')).toHaveText("Família");
    await tarifa.scrollIntoViewIfNeeded();
    await shot("ca04-tarifa-social-familia");
  });

  test("CA01 — registrar que Antônio recebe BPC e o perfil BPC do 15.7 passa a considerá-lo", async () => {
    expect(await profileBpc(), "perfil BPC antes do registro").toBe("0");

    await openIntake(F.santos);
    await openForm();
    const bpc = benefitName("bpc");
    await choose(tid("external-benefit-form-benefit"), bpc);
    await choose(tid("external-benefit-form-member"), "Antônio E2E 11733");
    await tid("external-benefit-form-status-receives").check();
    await submitForm();

    const record = card(bpc).filter({ hasText: "Antônio E2E 11733" });
    await expect(record.locator('[data-testid="external-benefit-status"]')).toHaveText("Recebe");
    await expect(record.locator('[data-testid="external-benefit-recipient"]')).toHaveText("Integrante: Antônio E2E 11733");
    await expect(record.locator('[data-testid="external-benefit-competency"]')).toBeVisible();
    await record.scrollIntoViewIfNeeded();
    await shot("ca01-bpc-antonio");

    expect(await profileBpc(), "perfil BPC depois do registro").toBe("1");
    await shot("ca01-apuracao-15-7-perfil-bpc");
  });

  test("CA07 — deixou de receber com a data; o mês corrente continua contando e o mês seguinte ao encerramento não", async () => {
    await openIntake(F.santos);
    const record = page
      .locator('[data-testid="external-benefit-card"][data-status="receives"]:visible')
      .filter({ hasText: "Antônio E2E 11733" })
      .first();
    await situation(record, "stop");
    // O diálogo já sugere a data de hoje: sem ela o registro não é salvo.
    await tid("external-benefit-situation-date").fill("");
    await tid("external-benefit-situation-confirm").click();
    await expect(tid("external-benefit-situation-date-error")).toHaveText("Informe a data.");
    await tid("external-benefit-situation-date").fill(iso(today()));
    await confirmSituation();

    const stopped = card(/Antônio E2E 11733/).first();
    await expect(stopped.locator('[data-testid="external-benefit-status"]')).toHaveText("Deixou de receber");
    await expect(stopped).toContainText(`Deixou de receber em ${br(today())}`);
    await stopped.scrollIntoViewIfNeeded();
    await shot("ca07-deixou-de-receber");

    // A família Oliveira (nova no mês) tem BPC encerrado no último dia do mês anterior: não conta.
    expect(await profileBpc(), "perfil BPC do mês corrente").toBe("1");
    await shot("ca07-apuracao-15-7-perfil-bpc");

    await openIntake(F.oliveira);
    const old = card(/E2E Oliveira 11733 Filha/).first();
    await expect(old.locator('[data-testid="external-benefit-status"]')).toHaveText("Deixou de receber");
    await expect(old).toContainText(`Deixou de receber em ${br(new Date(monthStart(0).getTime() - 86_400_000))}`);
    await old.scrollIntoViewIfNeeded();
    await shot("ca07-oliveira-encerrado-mes-anterior");
  });

  test("CA05 — encaminhada e depois recebe, mantendo a data do encaminhamento", async () => {
    await openIntake(F.lima);
    const record = card("Pé-de-Meia E2E 11733").first();
    await expect(record.locator('[data-testid="external-benefit-status"]')).toHaveText("Encaminhada");
    await situation(record, "receive");
    await confirmSituation();
    await expect(record.locator('[data-testid="external-benefit-status"]')).toHaveText("Recebe");
    await expect(record).toContainText(`Encaminhada em ${br(monthStart(1))}`);
    await record.scrollIntoViewIfNeeded();
    await shot("ca05-encaminhada-depois-recebe");
  });

  test("CA06 — não obteve: sem motivo não salva; com o motivo passa a Não obteve", async () => {
    await openIntake(F.lima);
    const record = card("Auxílio Gás E2E 11733").first();
    await situation(record, "not_obtained");
    await tid("external-benefit-situation-date").fill(iso(today()));
    await tid("external-benefit-situation-confirm").click();
    await expect(tid("external-benefit-situation-reason-error")).toHaveText(
      "Informe o motivo de a família não ter obtido o benefício.",
    );
    await shot("ca06-motivo-obrigatorio");

    await tid("external-benefit-situation-reason").fill("Massa E2E: documentação incompleta no órgão.");
    await confirmSituation();
    await expect(record.locator('[data-testid="external-benefit-status"]')).toHaveText("Não obteve");
    await record.scrollIntoViewIfNeeded();
    await shot("ca06-nao-obteve");
  });

  test("CA11 — registro de outra família ou inexistente responde 404, sem dados pessoais", async () => {
    await openIntake(F.santos);
    const other = await api("get", `/families/${id(F.santos)}/external-benefits/${id(102)}`);
    expect(other.status(), "registro da família Lima pela família Santos").toBe(404);
    const body = await other.text();
    expect(body).not.toMatch(/E2E Lima|Pé-de-Meia|Antônio/);

    const missing = await api("get", `/families/${id(F.santos)}/external-benefits/${id(999)}`);
    expect(missing.status(), "registro inexistente").toBe(404);

    const own = await api("get", `/families/${id(F.lima)}/external-benefits/${id(102)}`);
    expect(own.status(), "o mesmo registro pela própria família").toBe(200);

    if (process.env.CAPTURE_EVIDENCE === "1") {
      await fs.promises.mkdir(SHOTS, { recursive: true });
      await fs.promises.writeFile(
        path.join(SHOTS, "ca11-404.json"),
        JSON.stringify({ status: other.status(), body: JSON.parse(body || "{}") }, null, 2),
      );
    }
  });

  test("CA14 — correção auditada da data de início e cancelamento com motivo", async () => {
    await openIntake(F.costa);
    const record = card(/Rita E2E 11733/).first();
    await record.locator('[data-testid="external-benefit-action-correct"]').click();
    await expect(tid("external-benefit-correction-sheet")).toBeVisible();
    await expect(tid("external-benefit-correction-started_on")).toBeVisible({ timeout: 10_000 });
    const corrected = monthStart(4);
    await tid("external-benefit-correction-started_on").fill(iso(corrected));
    await shot("ca14-correcao-formulario");
    const put = page.waitForResponse((r) => r.url().includes(`/external-benefits/${id(101)}`) && r.request().method() === "PUT");
    await tid("external-benefit-correction-submit").click();
    expect((await put).status()).toBe(200);
    await expect(record).toContainText(`Recebe desde ${br(corrected)}`);
    await shot("ca14-corrigido");

    await page.goto("/app/auditoria");
    await dismissPlatformUpdates(page);
    await expect(page.getByTestId("tenant-audit-table")).toBeVisible({ timeout: 20_000 });
    const row = page.getByTestId("tenant-audit-row").filter({ hasText: "Correção" }).first();
    await expect(row).toBeVisible();
    // menu ⋮ da linha (padrão de listagem): abre o menu antes de "Ver detalhe"
    await row.getByTestId("tenant-audit-actions-trigger").click();
    await row.page().getByTestId("tenant-audit-view-detail").click();
    await expect(page.getByTestId("tenant-audit-detail")).toContainText(
      new RegExp(`${br(corrected)}|${iso(corrected)}`),
    );
    await shot("ca14-auditoria-correcao");
    await page.keyboard.press("Escape");

    await openIntake(F.costa);
    const again = card(/Rita E2E 11733/).first();
    await again.locator('[data-testid="external-benefit-action-cancel"]').click();
    await expect(tid("external-benefit-cancel-dialog")).toBeVisible();
    await tid("external-benefit-cancel-reason").fill("Massa E2E: registro feito na família errada.");
    const cancel = page.waitForResponse((r) => r.url().includes(`/${id(101)}/cancel`) && r.request().method() === "POST");
    await tid("external-benefit-cancel-confirm").click();
    expect((await cancel).status()).toBe(200);
    await page.waitForTimeout(700);
    await expect(again.locator('[data-testid="external-benefit-cancelled"]')).toHaveText("Cancelado");
    await expect(again).toContainText("Massa E2E: registro feito na família errada.");
    await again.scrollIntoViewIfNeeded();
    await shot("ca14-cancelado");
  });

  test("CA15 — encaminhada apontando o encaminhamento 09 já registrado, sem criar encaminhamento", async () => {
    await openIntake(F.oliveira);
    const seeded = tid("external-benefit-card").filter({ has: page.locator('[data-testid="external-benefit-referral"]') });
    await expect(seeded).toHaveCount(1);
    await expect(seeded.first().locator('[data-testid="external-benefit-referral"]')).toContainText("09");
    await seeded.first().scrollIntoViewIfNeeded();
    await shot("ca15-encaminhamento-da-massa");

    await openForm();
    const before = options.referrals.length;
    expect(options.referrals.map((r) => r.code)).toContain("09");
    await choose(tid("external-benefit-form-benefit"), benefitName("bpc"));
    await choose(tid("external-benefit-form-member"), "E2E Oliveira 11733 Avó");
    await tid("external-benefit-form-status-referred").check();
    await tid("external-benefit-form-referred-on").fill(iso(today()));
    await choose(tid("external-benefit-form-referral"), /09/);
    await shot("ca15-formulario-com-encaminhamento");
    await submitForm();

    const linked = tid("external-benefit-card").filter({ has: page.locator('[data-testid="external-benefit-referral"]') });
    await expect(linked).toHaveCount(2);
    const fresh = linked.filter({ hasText: "E2E Oliveira 11733 Avó" }).first();
    await expect(fresh.locator('[data-testid="external-benefit-status"]')).toHaveText("Encaminhada");
    await expect(fresh.locator('[data-testid="external-benefit-referral"]')).toContainText("09");
    await fresh.scrollIntoViewIfNeeded();
    await shot("ca15-encaminhada-vinculada");

    // Nenhum encaminhamento novo: as opções da família continuam com os mesmos encaminhamentos.
    await openForm();
    expect(options.referrals.length, "encaminhamentos da família").toBe(before);
    await page.keyboard.press("Escape");
  });
});
