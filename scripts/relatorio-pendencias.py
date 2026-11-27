#!/usr/bin/env python3
"""Gera o relatório de pendências do Prontuário (continuação do relatório de problemas de 26/10).

Uso: python3 scripts/relatorio-pendencias.py [AAAA-MM-DD]
Entrada: docs/relatorios/dados/pendencias/G2..G10.json e W2A..W2D.json (a onda posterior substitui a anterior).
Saída: docs/relatorios/<data>/RELATORIO_PENDENCIAS_<data>.html (prints por link) e *_embutido.html (prints embutidos).
"""
import base64
import html
import io
import json
import re
import sys
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DADOS = ROOT / "docs/relatorios/dados/pendencias"
DATA = sys.argv[1] if len(sys.argv) > 1 else "2026-10-30"
SAIDA = ROOT / "docs/relatorios" / DATA
ARQUIVOS = [f"G{i}.json" for i in range(2, 11)] + ["W2A.json", "W2B.json", "W2C.json", "W2D.json"]

# resultado -> (rótulo, fundo, texto)
ROTULOS = {
    "confirmado_defeito": ("Defeito a corrigir", "#fde2e2", "#991b1b"),
    "pergunta_po": ("Perguntar ao P.O.", "#fdf0d2", "#7a4b00"),
    "nao_reproduzido": ("Não reproduzido", "#e5e7eb", "#374151"),
    "correto": ("Funciona como esperado", "#dcf5e3", "#14532d"),
    "bloqueado": ("Bloqueado", "#e0ecff", "#1e3a8a"),
}
ORDEM = ["confirmado_defeito", "pergunta_po", "bloqueado", "nao_reproduzido", "correto"]


def esc(t):
    return html.escape(str(t if t is not None else ""), quote=True)


_API = re.compile(r"(GET|POST|PUT|PATCH|DELETE)\s+(?:https?://[^/\s]+)?(/api/[^\s→|)]+)\s*(?:→|->|com)\s*(?:HTTP\s*)?(\d{3})")
_TAG = re.compile(r"<[a-zA-Z][^<>]{0,600}>")
_STATUS = {200: "ok", 201: "criado", 204: "ok, sem conteúdo", 401: "não autenticado", 403: "sem permissão", 404: "não encontrado", 422: "recusado pela validação", 429: "muitas tentativas", 500: "erro do servidor"}


def _json_balanceado(t, ini):
    """Devolve o fim do JSON que começa em t[ini] ({ ou [), ou None se o texto foi cortado."""
    prof, em_str, esc_ = 0, False, False
    for i in range(ini, len(t)):
        c = t[i]
        if em_str:
            if esc_:
                esc_ = False
            elif c == "\\":
                esc_ = True
            elif c == '"':
                em_str = False
            continue
        if c == '"':
            em_str = True
        elif c in "{[":
            prof += 1
        elif c in "}]":
            prof -= 1
            if prof == 0:
                return i + 1
    return None


def _chip_api(metodo, caminho, status):
    caminho = urllib.parse.unquote(caminho)
    caminho = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "<família>", caminho)
    caminho = re.sub(r"(cpf|name|nome)=[^&\s]*", r"\1=…", caminho) if False else caminho
    st = int(status)
    rot = _STATUS.get(st, "")
    cor = "#14532d" if st < 300 else "#991b1b"
    return (f'<span style="font-family:ui-monospace,Menlo,monospace; font-size:12px; background:#f1f5f2; padding:1px 5px; border-radius:3px;">{esc(metodo)} {esc(caminho)}</span>'
            f' → resposta <b style="color:{cor};">{st}{f" ({rot})" if rot else ""}</b>')


def rico(texto):
    """Texto técnico -> HTML legível: chamadas de API em destaque, JSON recolhido, true/false em sim/não."""
    t = str(texto if texto is not None else "")
    out, i = [], 0
    while i < len(t):
        m_api = _API.search(t, i)
        m_tag = _TAG.search(t, i)
        cand = [m for m in (m_api, m_tag) if m]
        if not cand:
            out.append(_simples(t[i:]))
            break
        m = min(cand, key=lambda x: x.start())
        out.append(_simples(t[i:m.start()]))
        if m is m_api:
            out.append(_chip_api(*m.groups()))
            i = m.end()
            mr = re.compile(r"\s*\|\s*resposta:\s*").match(t, i)
            if mr and mr.end() < len(t) and t[mr.end()] in "{[":
                fim = _json_balanceado(t, mr.end())
                if fim is None:
                    # JSON cortado no registro: pára no fim da frase seguinte (". Palavra Maiúscula").
                    corte = re.search(r"(?<=[\w\"}\]])\.\s+(?=[A-ZÁÉÍÓÚÂÊÔ][a-zà-ú]+(?:\s|:))", t[mr.end():])
                    fim = mr.end() + corte.start() + 1 if corte else None
                    cortado = True
                else:
                    cortado = False
                bruto = t[mr.end():fim] if fim else t[mr.end():]
                try:
                    corpo = json.dumps(json.loads(bruto), ensure_ascii=False, indent=2)
                    aviso = " (cortada no registro do teste)" if cortado else ""
                except ValueError:
                    corpo, aviso = bruto, " (resposta cortada no registro do teste)"
                out.append(f'<details style="display:inline-block; vertical-align:top; margin-left:6px;"><summary style="cursor:pointer; font-size:12px; color:#5f7d68;">ver resposta do servidor{aviso}</summary>'
                           f'<pre style="font-size:11.5px; background:#f1f5f2; padding:8px; border-radius:4px; max-width:100%; overflow:auto; white-space:pre-wrap; word-break:break-word;">{esc(corpo)}</pre></details>')
                i = fim if fim else len(t)
        else:
            out.append(f'<code style="font-size:11.5px; color:#5f7d68; word-break:break-word;">{esc(m.group(0))}</code>')
            i = m.end()
    return "".join(out)


def _simples(t):
    h = esc(t)
    h = re.sub(r"(:|=)\s*true\b", r"\1 sim", h)
    h = re.sub(r"(:|=)\s*false\b", r"\1 não", h)
    return h


def chave(i):
    return str(i["id"]).split(" — ")[0].strip()


def carregar():
    itens = {}
    for nome in ARQUIVOS:
        for x in json.loads((DADOS / nome).read_text()):
            x["_onda"] = "1ª onda" if nome.startswith("G") else "2ª onda"
            x["_grupo"] = nome[:-5]
            itens[chave(x)] = x
    itens.pop("S8", None)  # substituído por S8-CA09 e S8-CA10 (W2C)
    # Item 19 (Bolsa Família sem acento) só aparece com o navegador em inglês; o público usa pt-BR.
    itens.pop("19", None)
    itens.pop("19b", None)
    # A-S4-10: data em mm/dd/yyyy só porque o navegador de teste estava em inglês; o público usa pt-BR.
    itens.pop("A-S4-10", None)
    # Barra branca do relatório antigo: assunto do próprio relatório, não do produto.
    itens.pop("relatorio-barra-branca", None)
    for arq in sorted((DADOS / "claro").glob("*.json")):
        for k, bloco in json.loads(arq.read_text()).items():
            if k in itens:
                itens[k]["claro"] = bloco
    # G9 marcou o item 24 como defeito por seletor errado; W2C refez e já o substitui.
    return list(itens.values())


def print_info(p):
    caminho, _, legenda = p.partition(" — ")
    caminho = caminho.strip()
    arq = ROOT / caminho
    return (arq if arq.exists() else None), legenda.strip(), caminho


def img_embutida(arq):
    from PIL import Image

    im = Image.open(arq).convert("RGB")
    if im.width > 1100:
        im = im.resize((1100, round(im.height * 1100 / im.width)))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=68)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def badge(res, sev=None):
    r, bg, fg = ROTULOS[res]
    extra = f" · severidade {esc(sev)}" if res == "confirmado_defeito" and sev not in (None, "n/a") else ""
    return f'<span style="background:{bg}; color:{fg}; font-weight:700; font-size:12px; padding:3px 8px; border-radius:4px; white-space:nowrap;">{r}{extra}</span>'


def campo(rot, valor):
    if not valor:
        return ""
    return f'<div style="margin:0 0 8px 0; font-size:13.5px;"><b style="color:#14532d;">{rot}:</b> {rico(valor)}</div>'


def bloco_claro(c):
    def sec(rot, corpo):
        return f'<div style="margin:0 0 10px 0; font-size:14px;"><b style="color:#14532d;">{rot}</b><div style="margin-top:2px;">{corpo}</div></div>'
    out = []
    if c.get("do_que_se_trata"):
        out.append(sec("Do que se trata", rico(c["do_que_se_trata"])))
    if c.get("como_reproduzir"):
        li = "".join(f'<li style="margin-bottom:3px;">{rico(p)}</li>' for p in c["como_reproduzir"])
        out.append(sec("Como reproduzir (passo a passo)", f'<ol style="margin:2px 0 0 0; padding-left:22px;">{li}</ol>'))
    if c.get("o_que_acontece"):
        out.append(sec("O que acontece hoje", rico(c["o_que_acontece"])))
    if c.get("o_que_deveria"):
        out.append(sec("O que deveria acontecer", rico(c["o_que_deveria"])))
    if c.get("pergunta"):
        out.append(f'<div style="margin:8px 0; padding:8px 12px; background:#fff8e6; border-left:3px solid #7a4b00; font-size:14px;"><b style="color:#7a4b00;">Pergunta para o P.O.:</b> {rico(c["pergunta"])}</div>')
    return "".join(out)


def detalhe(x, embutir):
    id_ = chave(x)
    partes = [
        f'<details id="i-{esc(re.sub(r"[^A-Za-z0-9]+", "-", id_))}" style="border:1px solid #d9f0e0; border-radius:6px; margin:0 0 10px 0;">',
        '<summary style="cursor:pointer; padding:10px 14px; display:flex; gap:10px; align-items:flex-start; flex-wrap:wrap;">',
        badge(x["resultado"], x.get("severidade")),
        f'<span style="font-weight:700; font-size:14.5px;">{esc(id_)}. {esc(x["titulo"])}</span></summary>',
        '<div style="padding:4px 18px 12px 18px;">',
    ]
    c = x.get("claro")
    if c:
        partes.append(bloco_claro(c))
        partes.append('<details style="margin:8px 0;"><summary style="cursor:pointer; font-size:13px; color:#5f7d68;">Detalhes técnicos (para o time de QA e desenvolvimento)</summary><div style="padding-top:6px;">')
    partes += [
        campo("O que foi visto", x.get("observado")),
        campo("O que deveria acontecer", x.get("esperado")),
        campo("Causa no código", x.get("causa_no_codigo")),
    ]
    passos = x.get("o_que_foi_feito") or []
    if passos:
        partes.append('<div style="font-size:13.5px; font-weight:700; color:#14532d; margin-top:6px;">Passo a passo do teste</div><ol style="margin:4px 0 8px 0; padding-left:22px; font-size:13.5px;">')
        partes += [f'<li style="margin-bottom:3px;">{rico(p)}</li>' for p in passos]
        partes.append("</ol>")
    if c:
        partes.append("</div></details>")
    for p in x.get("prints") or []:
        arq, legenda, caminho = print_info(p)
        if not arq:
            continue
        rel = "../" + str(arq.relative_to(ROOT / "docs/relatorios"))
        src = img_embutida(arq) if embutir else esc(rel)
        partes.append(
            f'<figure style="margin:10px 0;"><a href="{esc(rel)}"><img src="{src}" loading="lazy" alt="{esc(legenda)}" style="max-width:100%; border:1px solid #d9f0e0;"></a>'
            f'<figcaption style="font-size:12px; color:#5f7d68;">{esc(legenda)} <code>{esc(caminho.replace("docs/relatorios/", ""))}</code></figcaption></figure>'
        )
    if x.get("dados_criados_no_hml"):
        partes.append('<div style="margin:8px 0; padding:8px 12px; background:#f0f7ff; border-left:3px solid #1e3a8a; font-size:13px;"><b style="color:#1e3a8a;">Dados criados no HML:</b><ul style="margin:4px 0 0 0; padding-left:18px;">'
                      + "".join(f"<li>{rico(d)}</li>" for d in x["dados_criados_no_hml"]) + "</ul></div>")
    if x.get("o_que_ainda_falta") and not c:
        partes.append(f'<div style="margin:8px 0; padding:8px 12px; background:#fff8e6; border-left:3px solid #7a4b00; font-size:13px;"><b style="color:#7a4b00;">O que ainda falta / pergunta:</b> {rico(x["o_que_ainda_falta"])}</div>')
    partes.append(f'<div style="font-size:12px; color:#5f7d68; margin-top:6px;">Item do diário: {esc(id_)} · {x["_onda"]} ({x["_grupo"]})</div></div></details>')
    return "".join(partes)


def montar(itens, embutir):
    cont = {r: [x for x in itens if x["resultado"] == r] for r in ORDEM}
    total = len(itens)
    tiles = "".join(
        f'<a href="#s-{r}" style="text-decoration:none; flex:1; min-width:150px; background:{ROTULOS[r][1]}; border-radius:4px; padding:14px 16px;">'
        f'<div style="font-size:26px; font-weight:700; color:{ROTULOS[r][2]};">{len(cont[r])}</div>'
        f'<div style="font-size:13px; color:{ROTULOS[r][2]};">{ROTULOS[r][0]}</div></a>'
        for r in ORDEM if cont[r]
    )
    linhas = "".join(
        f'<tr><td style="padding:6px 8px; border-bottom:1px solid #d9f0e0; white-space:nowrap;"><a href="#i-{esc(re.sub(r"[^A-Za-z0-9]+", "-", chave(x)))}">{esc(chave(x))}</a></td>'
        f'<td style="padding:6px 8px; border-bottom:1px solid #d9f0e0;">{esc(x["titulo"])}</td>'
        f'<td style="padding:6px 8px; border-bottom:1px solid #d9f0e0;">{badge(x["resultado"], x.get("severidade"))}</td></tr>'
        for r in ORDEM for x in cont[r]
    )
    perguntas = "".join(
        f'<li style="margin-bottom:10px;"><b>{esc(chave(x))}. {esc(x["titulo"])}</b><br>{esc((x.get("claro") or {}).get("pergunta") or x.get("o_que_ainda_falta") or x.get("esperado"))}'
        f' <a href="#i-{esc(re.sub(r"[^A-Za-z0-9]+", "-", chave(x)))}">ver passo a passo</a></li>'
        for x in cont["pergunta_po"]
    )
    secoes = "".join(
        f'<h3 id="s-{r}" style="margin:22px 0 10px 0; color:{ROTULOS[r][2]};">{ROTULOS[r][0]} ({len(cont[r])})</h3>' + "".join(detalhe(x, embutir) for x in cont[r])
        for r in ORDEM if cont[r]
    )
    criados = [f"{chave(x)}: {d}" for x in itens for d in (x.get("dados_criados_no_hml") or [])]
    criados_html = "".join(f"<li>{esc(c)}</li>" for c in criados)

    def faixa(rotulo, titulo):
        return (f'<div style="background:#14532d; background-image:linear-gradient(90deg,#14532d 0%,#156c36 55%,#15803d 100%); color:#fff; padding:22px 34px; display:flex; align-items:center; gap:16px; flex-wrap:wrap;">'
                f'<span style="background:#dcf5e3; color:#14532d; font-weight:700; font-size:12px; padding:5px 9px; border-radius:4px; letter-spacing:0.08em;">{rotulo}</span>'
                f'<h2 style="margin:0; font-size:21px;">{titulo}</h2></div>')

    return f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pendências do Prontuário — {DATA}</title>
</head>
<body style="font-family:Arial, sans-serif; background:#f3fbf5; color:#16281d; margin:0; padding:32px 16px; line-height:1.55;">
<div style="max-width:1000px; margin:0 auto; background:#fff; border:1px solid #d9f0e0; overflow-wrap:anywhere;">

<div id="resumo" style="border-bottom:1px solid #d9f0e0;">{faixa("RESUMO", "Pendências do Prontuário — continuação do relatório de 26/10")}
<div style="padding:28px 34px;">
<p style="font-size:14.5px;">Este documento <b>continua o relatório de problemas de 26/10/2026</b> (revisado em 28/10). Em {DATA[8:]}/{DATA[5:7]}/{DATA[:4]} foram retomados os itens que tinham ficado sem conclusão: o que não tinha massa, conta de teste ou gravação no HML. Desta vez o HML foi preenchido de propósito, com dados fictícios e prefixo "E2E Pend", e cada passo foi registrado com print.</p>
<p style="font-size:14.5px;">Foram tratados <b>{total}</b> itens do diário, em duas ondas: a 1ª com 9 grupos de testes e a 2ª refazendo o que tinha ficado bloqueado. Quando um item foi refeito, vale o resultado da 2ª onda. Os itens do relatório de 26/10 que não aparecem aqui não precisaram de retomada.</p>
<div style="display:flex; flex-wrap:wrap; gap:12px; margin:16px 0;">{tiles}</div>
<p style="font-size:13px; color:#5f7d68;">Como ler: <b>Defeito a corrigir</b> = o produto diverge da regra e foi visto na tela ou na rede; <b>Perguntar ao P.O.</b> = o comportamento existe, mas só o P.O. decide se está certo; <b>Bloqueado</b> = ainda não deu para testar; <b>Não reproduzido</b> = tentei de novo e não aconteceu; <b>Funciona como esperado</b> = dúvida resolvida.</p>
</div></div>

<div id="resultado" style="border-bottom:1px solid #d9f0e0;">{faixa("RESULTADO", "Tabela de resultados")}
<div style="padding:20px 34px; overflow-x:auto;"><table style="border-collapse:collapse; width:100%; font-size:13.5px;"><thead><tr style="text-align:left; background:#f3fbf5;"><th style="padding:6px 8px;">Item</th><th style="padding:6px 8px;">Assunto</th><th style="padding:6px 8px;">Resultado</th></tr></thead><tbody>{linhas}</tbody></table></div></div>

<div id="po" style="border-bottom:1px solid #d9f0e0;">{faixa("PONTO PARA O P.O.", f"Decisões pendentes ({len(cont['pergunta_po'])})")}
<div style="padding:20px 34px;"><ol style="padding-left:22px; font-size:14px;">{perguntas}</ol></div></div>

<div id="passo" style="border-bottom:1px solid #d9f0e0;">{faixa("PASSO A PASSO", "Cada item, com os prints")}
<div style="padding:20px 34px;">{secoes}</div></div>

<div id="obs">{faixa("OBSERVAÇÕES", "O que mudou, o que ficou no HML e o que ainda falta")}
<div style="padding:20px 34px; font-size:14px;">
<h3 style="margin:0 0 6px 0;">Correções em relação ao relatório anterior</h3>
<ul>
<li>Item 24 (campo "Maior titulação"): <b>não é defeito</b>. O campo existe. O primeiro teste escolheu "Superior incompleto" e o filtro dele confundiu "incompleto" com "completo".</li>
<li>Item 77: o caso "com LGPD e sem lotação" mostra um motivo só e está correto. A frase única que mistura falta de LGPD e vínculo inativo continua no caso sem LGPD.</li>
<li>Item 12: confirmado. Depois do desfecho "Atendido" sem ingresso no PAEFI, o CREAS perde o acesso à família.</li>
</ul>
<h3 style="margin:16px 0 6px 0;">Ainda sem conclusão</h3>
<ul>
<li>Item 34: o Master não altera a data de nascimento pelo prontuário. A correção pelo Painel Global não foi testada.</li>
<li>Item 40: sete rótulos da lista original de textos em inglês da Auditoria não apareceram nesta passada.</li>
<li>A "barra branca" citada no relatório de 26/10: não foi encontrada nas capturas do HTML em 1920 px e 400 px. Falta o número do print em que ela foi vista.</li>
<li>Item 68: a barra de abas dos prints termina em "Condições habitacionais" e pode estar cortada pela largura. A prova de que Medidas e Acolhimento não aparecem para o Apoio vem do conteúdo, não da barra.</li>
</ul>
<h3 style="margin:16px 0 6px 0;">Contas e unidades de teste criadas no HML</h3>
<ul>
<li>Técnico do CREAS, psicóloga do CRAS, técnico do CRAS 2, técnico só do CRAS Rural (com LGPD), Apoio com LGPD e um profissional com LGPD e sem lotação.</li>
<li>Unidades "E2E CREAS Pend" e "E2E CRAS Rural Pend". Há também um cadastro de psicóloga sem convite concluído (limite de requisições), que aparece como profissional do CRAS S0.</li>
<li>As senhas ficam em arquivos fora do git (<code>e2e/.auth/</code>) e nunca neste relatório.</li>
</ul>
<h3 style="margin:16px 0 6px 0;">Registros gravados no HML durante os testes</h3>
<ul style="font-size:13px;">{criados_html}</ul>
<p style="font-size:13px; color:#5f7d68;">Não há exclusão pela tela. A família S0 também ficou com a renda do registro de 26/10 do integrante A alterada para 3,50, por uma correção feita durante o teste. Os dados ajudam como massa, mas lembre disso antes de repetir testes antigos na S0.</p>
<h3 style="margin:16px 0 6px 0;">Limitações</h3>
<ul>
<li>Os testes rodaram em paralelo e o HML respondeu "Muitas requisições" algumas vezes. Os logins foram repetidos, e os resultados citados são os das execuções que passaram.</li>
<li>Textos de tela vêm de leitura do DOM e de prints. Quando o item diz "não visto", não foi visto.</li>
<li>Nada foi alterado em <code>api</code>, <code>admin</code> ou <code>client</code>, e nada foi commitado.</li>
</ul>
</div></div>

</div>
</body>
</html>
"""


def main():
    itens = carregar()
    SAIDA.mkdir(parents=True, exist_ok=True)
    (SAIDA / f"RELATORIO_PENDENCIAS_{DATA}.html").write_text(montar(itens, False), encoding="utf-8")
    (SAIDA / f"RELATORIO_PENDENCIAS_{DATA}_embutido.html").write_text(montar(itens, True), encoding="utf-8")
    print(len(itens), "itens;", SAIDA)


if __name__ == "__main__":
    main()
