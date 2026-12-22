import { expect, type Page, test } from "@playwright/test";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11913 (CA02 / BR-007) — geometria do menu de abas fixo do prontuário. Complementa o E2E-099 (declarativo, que
 * confere o menu e a aba ativa em cada aba): o DSL não mede posição, então aqui ficam (a) menu colado no topo e nas
 * laterais ao rolar, (b) primeiro título da nova aba abaixo do menu ao trocar de aba com a página rolada e (c) o título
 * e os botões de "Benefícios a que a família pode ter acesso" abaixo do menu. Sessão herdada do `chromium-tenant`;
 * família fictícia da massa E2E; nenhuma variante grava dados nem exibe dado pessoal.
 */

const FAMILY = "00000000-0000-4000-8000-000011552001";
const GROUPS: Record<string, string[]> = {
  familia: ["resumo", "composicao", "vulnerabilidades", "anotacoes"],
  diagnostico: ["habitacao", "trabalho-renda", "saude", "convivencia", "condicionalidades"],
  atendimento: [
    "ingresso",
    "atendimentos",
    "encaminhamentos",
    "acompanhamento",
    "participacao",
    "beneficios",
    "acompanhamento-beneficio",
    "documentos",
  ],
  pse: ["violencia", "medidas-socioeducativas", "acolhimento"],
};
const ALL = Object.values(GROUPS).flat();
const SIZES = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
];

type Geo = { navTop: number; navBottom: number; navLeft: number; navRight: number; rootTop: number; rootLeft: number; rootRight: number; max: number; stuck: boolean };

/** Rola o contêiner rolável (o `<main>` do layout) e devolve a geometria do menu e do contêiner. */
async function scrollAndMeasure(page: Page, to: number): Promise<Geo> {
  return page.evaluate(async (target) => {
    const nav = document.querySelector<HTMLElement>('[data-testid="family-record-nav"]')!;
    let root: HTMLElement | null = nav.parentElement;
    while (root && root !== document.body) {
      const oy = getComputedStyle(root).overflowY;
      if (oy === "auto" || oy === "scroll") break;
      root = root.parentElement;
    }
    const r = root as HTMLElement;
    const max = r.scrollHeight - r.clientHeight;
    r.scrollTop = Math.min(target, max);
    await new Promise((res) => setTimeout(res, 250));
    const n = nav.getBoundingClientRect();
    const rr = r.getBoundingClientRect();
    return {
      navTop: n.top,
      navBottom: n.bottom,
      navLeft: n.left,
      navRight: n.right,
      rootTop: rr.top + r.clientTop,
      rootLeft: rr.left + r.clientLeft,
      rootRight: rr.left + r.clientLeft + r.clientWidth,
      max,
      stuck: nav.dataset.stuck === "true",
    };
  }, to);
}

/**
 * Leva o título da seção (o primeiro depois do menu, ou o de texto `text`) a 20px abaixo do menu fixo — o "início da
 * seção" ao rolar de volta — e devolve as medidas. Com o menu preso, o título nunca pode ficar atrás dele.
 */
async function alignHeading(page: Page, text?: string) {
  return page.evaluate(async (wanted) => {
    const nav = document.querySelector<HTMLElement>('[data-testid="family-record-nav"]')!;
    let root: HTMLElement | null = nav.parentElement;
    while (root && root !== document.body) {
      const oy = getComputedStyle(root).overflowY;
      if (oy === "auto" || oy === "scroll") break;
      root = root.parentElement;
    }
    const r = root as HTMLElement;
    const heads = Array.from(document.querySelectorAll<HTMLElement>("h2, h3, h4")).filter(
      (h) =>
        !nav.contains(h) &&
        (nav.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
        h.getClientRects().length > 0 &&
        (!wanted || (h.textContent ?? "").includes(wanted)),
    );
    if (!heads.length) return null;
    const h = heads[0];
    r.scrollTop += h.getBoundingClientRect().top - nav.getBoundingClientRect().bottom - 20;
    await new Promise((res) => setTimeout(res, 300));
    return {
      top: h.getBoundingClientRect().top,
      navBottom: nav.getBoundingClientRect().bottom,
    };
  }, text);
}

async function open(page: Page, tab: string) {
  await page.goto(`/app/cadastros/familias/${FAMILY}?tab=${tab}`);
  await dismissPlatformUpdates(page);
  await expect(page.getByTestId("family-record-nav"), `aba ${tab}: menu`).toBeVisible({ timeout: 15000 });
  await expect(page.locator(`[data-testid="family-tab-${tab}"][aria-selected="true"]`)).toHaveCount(1, { timeout: 15000 });
}

for (const size of SIZES) {
  test.describe(`HU #11913 — menu de abas fixo do prontuário em ${size.width}x${size.height}`, () => {
    test.use({ viewport: size });
    test.setTimeout(240_000);

    test("(a) menu colado no topo e nas laterais em todas as abas", async ({ page }) => {
      for (const tab of ALL) {
        await open(page, tab);
        const g0 = await scrollAndMeasure(page, 0);
        const natural = g0.navTop - g0.rootTop;
        if (g0.max < natural + 2) continue; // aba curta demais para o menu chegar a fixar
        const g = await scrollAndMeasure(page, natural + 300);
        expect(g.stuck, `${tab}: data-stuck`).toBe(true);
        expect(Math.abs(g.navTop - g.rootTop), `${tab}: topo`).toBeLessThanOrEqual(1);
        expect(Math.abs(g.navLeft - g.rootLeft), `${tab}: lateral esquerda`).toBeLessThanOrEqual(1);
        expect(Math.abs(g.navRight - g.rootRight), `${tab}: lateral direita`).toBeLessThanOrEqual(1);
      }
    });

    test("(b) trocar de aba com a página rolada deixa o título abaixo do menu", async ({ page }) => {
      for (const [group, sections] of Object.entries(GROUPS)) {
        await open(page, sections[0]);
        for (const next of sections.slice(1)) {
          await scrollAndMeasure(page, 600);
          await page.getByTestId(`family-tab-${next}`).click();
          await expect(page.locator(`[data-testid="family-tab-${next}"][aria-selected="true"]`)).toHaveCount(1);
          await page.waitForTimeout(500);
          const m = await alignHeading(page);
          if (!m) continue; // aba sem título de seção
          expect(m.top, `${group}/${next}: título abaixo do menu`).toBeGreaterThanOrEqual(m.navBottom - 1);
        }
      }
    });

    test("(c) Benefícios: título e botões da seção abaixo do menu", async ({ page }) => {
      await open(page, "beneficios");
      const heading = page.getByRole("heading", { name: "Benefícios a que a família pode ter acesso" });
      await expect(heading).toBeVisible({ timeout: 15000 });
      const m = await alignHeading(page, "Benefícios a que a família pode ter acesso");
      expect(m, "título encontrado").not.toBeNull();
      expect(m!.top, "título da seção").toBeGreaterThanOrEqual(m!.navBottom - 1);
      const navBottom = m!.navBottom;
      const hb = await heading.boundingBox();
      const buttons = heading.locator("xpath=ancestor::section[1]").getByRole("button");
      const count = await buttons.count();
      for (let i = 0; i < count; i++) {
        const b = await buttons.nth(i).boundingBox();
        if (b && Math.abs(b.y - hb!.y) < 120) expect(b.y, `botão ${i} da seção`).toBeGreaterThanOrEqual(navBottom - 1);
      }
    });
  });
}
