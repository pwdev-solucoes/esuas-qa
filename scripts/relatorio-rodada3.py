#!/usr/bin/env python3
"""Gera o relatório da Rodada 3: itens que estavam bloqueados, não reproduzidos ou sem teste no relatório de pendências.

Uso: python3 scripts/relatorio-rodada3.py [AAAA-MM-DD]
Entrada: docs/relatorios/dados/rodada3/*.json (cada arquivo é uma lista de itens, com o bloco "claro" dentro do item).
Saída: docs/relatorios/<data>/RELATORIO_RODADA3_<data>.html (prints por link) e *_embutido.html (prints embutidos).
Reaproveita a formatação de scripts/relatorio-pendencias.py (item, selos, texto técnico legível).
"""
import importlib.util
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = sys.argv[1] if len(sys.argv) > 1 else "2026-11-04"
DADOS = ROOT / "docs/relatorios/dados/rodada3"
SAIDA = ROOT / "docs/relatorios" / DATA

_spec = importlib.util.spec_from_file_location("pend", ROOT / "scripts/relatorio-pendencias.py")
pend = importlib.util.module_from_spec(_spec)
sys.argv = [sys.argv[0], DATA]
_spec.loader.exec_module(pend)

esc, rico, badge, ROTULOS, ORDEM, chave, detalhe = pend.esc, pend.rico, pend.badge, pend.ROTULOS, pend.ORDEM, pend.chave, pend.detalhe


def ancora(x):
    return esc(re.sub(r"[^A-Za-z0-9]+", "-", chave(x)))


def carregar():
    itens = []
    for arq in sorted(DADOS.glob("lote?.json")):
        for x in json.loads(arq.read_text()):
            x["_onda"] = "Rodada 3"
            x["_grupo"] = arq.stem
            itens.append(x)
    return itens


def montar(itens, embutir):
    cont = {r: [x for x in itens if x["resultado"] == r] for r in ORDEM}
    tiles = "".join(
        f'<a href="#s-{r}" style="text-decoration:none; flex:1; min-width:150px; background:{ROTULOS[r][1]}; border-radius:4px; padding:14px 16px;">'
        f'<div style="font-size:26px; font-weight:700; color:{ROTULOS[r][2]};">{len(cont[r])}</div>'
        f'<div style="font-size:13px; color:{ROTULOS[r][2]};">{ROTULOS[r][0]}</div></a>'
        for r in ORDEM if cont[r]
    )
    linhas = "".join(
        f'<tr><td style="padding:6px 8px; border-bottom:1px solid #d9f0e0; white-space:nowrap;"><a href="#i-{ancora(x)}">{esc(chave(x))}</a></td>'
        f'<td style="padding:6px 8px; border-bottom:1px solid #d9f0e0;">{esc(x["titulo"])}</td>'
        f'<td style="padding:6px 8px; border-bottom:1px solid #d9f0e0;">{badge(x["resultado"], x.get("severidade"))}</td></tr>'
        for r in ORDEM for x in cont[r]
    )
    perguntas = "".join(
        f'<li style="margin-bottom:10px;"><b>{esc(chave(x))}. {esc(x["titulo"])}</b><br>{rico((x.get("claro") or {}).get("pergunta") or x.get("o_que_ainda_falta") or x.get("esperado"))}'
        f' <a href="#i-{ancora(x)}">ver passo a passo</a></li>'
        for x in cont["pergunta_po"]
    ) or "<li>Nenhuma decisão nova nesta rodada.</li>"
    secoes = "".join(
        f'<h3 id="s-{r}" style="margin:22px 0 10px 0; color:{ROTULOS[r][2]};">{ROTULOS[r][0]} ({len(cont[r])})</h3>' + "".join(detalhe(x, embutir) for x in cont[r])
        for r in ORDEM if cont[r]
    )
    criados = "".join(f"<li><b>{esc(chave(x))}:</b> {rico(d)}</li>" for x in itens for d in (x.get("dados_criados_no_hml") or []))

    def faixa(rotulo, titulo):
        return (f'<div style="background:#14532d; background-image:linear-gradient(90deg,#14532d 0%,#156c36 55%,#15803d 100%); color:#fff; padding:22px 34px; display:flex; align-items:center; gap:16px; flex-wrap:wrap;">'
                f'<span style="background:#dcf5e3; color:#14532d; font-weight:700; font-size:12px; padding:5px 9px; border-radius:4px; letter-spacing:0.08em;">{rotulo}</span>'
                f'<h2 style="margin:0; font-size:21px;">{titulo}</h2></div>')

    d = f"{DATA[8:]}/{DATA[5:7]}/{DATA[:4]}"
    return f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Rodada 3 — itens bloqueados e sem teste — {DATA}</title>
</head>
<body style="font-family:Arial, sans-serif; background:#f3fbf5; color:#16281d; margin:0; padding:32px 16px; line-height:1.55;">
<div style="max-width:1000px; margin:0 auto; background:#fff; border:1px solid #d9f0e0; overflow-wrap:anywhere;">

<div id="resumo" style="border-bottom:1px solid #d9f0e0;">{faixa("RESUMO", "Rodada 3: o que estava bloqueado ou sem teste")}
<div style="padding:28px 34px;">
<p style="font-size:14.5px;">Este documento é a <b>3ª rodada</b> do relatório de pendências do Prontuário (as anteriores são o relatório de problemas de 26/10 e o de pendências de {d}). Em {d} foram executados no HML os itens que tinham ficado <b>bloqueados</b>, <b>não reproduzidos</b> ou <b>sem teste</b>, com dados fictícios (prefixo "E2E Rodada3") e um print por passo.</p>
<p style="font-size:14.5px;">Foram tratados <b>{len(itens)}</b> itens. Cada um traz: do que se trata, como reproduzir passo a passo, o que acontece hoje, o que deveria acontecer e, quando é decisão de produto, a pergunta ao P.O. com opções A/B. Os detalhes técnicos ficam recolhidos no fim de cada item.</p>
<div style="display:flex; flex-wrap:wrap; gap:12px; margin:16px 0;">{tiles}</div>
<p style="font-size:13px; color:#5f7d68;">Como ler: <b>Defeito a corrigir</b> = o produto diverge da regra e foi visto na tela ou na rede; <b>Perguntar ao P.O.</b> = o comportamento existe, mas só o P.O. decide se está certo; <b>Bloqueado</b> = não deu para testar (o motivo está no item); <b>Não reproduzido</b> = tentei de novo e não aconteceu; <b>Funciona como esperado</b> = dúvida resolvida.</p>
</div></div>

<div id="resultado" style="border-bottom:1px solid #d9f0e0;">{faixa("RESULTADO", "Tabela de resultados")}
<div style="padding:20px 34px; overflow-x:auto;"><table style="border-collapse:collapse; width:100%; font-size:13.5px;"><thead><tr style="text-align:left; background:#f3fbf5;"><th style="padding:6px 8px;">Item</th><th style="padding:6px 8px;">Assunto</th><th style="padding:6px 8px;">Resultado</th></tr></thead><tbody>{linhas}</tbody></table></div></div>

<div id="po" style="border-bottom:1px solid #d9f0e0;">{faixa("PONTO PARA O P.O.", f"Decisões pendentes ({len(cont['pergunta_po'])})")}
<div style="padding:20px 34px;"><ol style="padding-left:22px; font-size:14px;">{perguntas}</ol></div></div>

<div id="passo" style="border-bottom:1px solid #d9f0e0;">{faixa("PASSO A PASSO", "Cada item, com os prints")}
<div style="padding:20px 34px;">{secoes}</div></div>

<div id="obs">{faixa("OBSERVAÇÕES", "Dados criados no HML")}
<div style="padding:20px 34px;">
<p style="font-size:13.5px;">Não há exclusão pela tela. Os dados de teste abaixo ficam no HML (limpeza pelo banco):</p>
<ul style="font-size:13px;">{criados or "<li>Nenhum dado novo.</li>"}</ul>
<p style="font-size:13px; color:#5f7d68;">Código analisado: repositórios locais em 24/10/2026; o remoto (Sprint 26, 04/11/2026) está à frente (api 87 commits, client 53). A versão publicada no HML não foi confirmada.</p>
</div></div>
</div></body></html>"""


def main():
    itens = carregar()
    SAIDA.mkdir(parents=True, exist_ok=True)
    (SAIDA / f"RELATORIO_RODADA3_{DATA}.html").write_text(montar(itens, False), encoding="utf-8")
    (SAIDA / f"RELATORIO_RODADA3_{DATA}_embutido.html").write_text(montar(itens, True), encoding="utf-8")
    print(len(itens), "itens;", SAIDA)


if __name__ == "__main__":
    main()
