// Gera PDF A4 a partir do HTML embutido de um relatório (prints dentro do HTML).
// Uso (na raiz do esuas-qa): node scripts/gerar-pdf-relatorio.mjs <entrada_embutido.html> <saida.pdf>
// Abre todos os <details> (nada fica escondido) e numera as páginas. Sem "break-inside: avoid" em details:
// itens longos quebram entre páginas (com a regra, o PDF ganhava páginas em branco).
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const [entrada, saida] = process.argv.slice(2);
if (!entrada || !saida) {
  console.error('Uso: node scripts/gerar-pdf-relatorio.mjs <entrada_embutido.html> <saida.pdf>');
  process.exit(1);
}
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto('file://' + resolve(entrada), { waitUntil: 'load', timeout: 120_000 });
await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
await page.emulateMedia({ media: 'print' });
await page.addStyleTag({ content: 'figure{break-inside:avoid} img{max-height:200mm;object-fit:contain} pre{white-space:pre-wrap}' });
await page.waitForTimeout(1500);
await page.pdf({
  path: resolve(saida),
  format: 'A4',
  printBackground: true,
  margin: { top: '12mm', bottom: '14mm', left: '10mm', right: '10mm' },
  displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#666"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
});
await browser.close();
