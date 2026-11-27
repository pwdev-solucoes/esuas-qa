#!/usr/bin/env python3
"""Gera o relatório HTML de teste de aceite no HML a partir de um JSON.

Uso: python3 scripts/gerar-relatorio-hml.py docs/relatorios/dados/HU-<n>.json

Saída (docs/relatorios/, ignorado pelo git):
  <data>/RELATORIO_HU-<n>_<data>.html imagens embutidas em base64 (arquivo único, anexável)
  RELATORIO_HU-<n>_<data>_links.html  imagens por caminho relativo (leve, para conferir)

Schema do JSON: ver .claude/skills/hml-acceptance-test/references/schema-relatorio.md
Campos de texto aceitam HTML inline (<b>, <code>, <i>).
"""
import base64, html, json, mimetypes, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REL = ROOT / "docs" / "relatorios"
STATUS = {
    "passou": ("Passou", "#dcf5e3", "#14532d"),
    "parcial": ("Parcial", "#fdf0d2", "#7a4b00"),
    "nao_executado": ("Não executado", "#e5e7eb", "#4b5563"),
    "falhou": ("Falhou", "#fde2e2", "#991b1b"),
}
GREEN = "#14532d"


def img(item, embed):
    p = (REL / item["arquivo"]).resolve()
    if embed == "leve":  # imagens reduzidas (largura 1200) em JPEG q70, embutidas
        from PIL import Image
        import io
        im = Image.open(p).convert("RGB")
        if im.width > 1200:
            im = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=70, optimize=True)
        src = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    elif embed == "compacto":  # PNG de 256 cores otimizado, mesmo tamanho em pixels: prints de tela ficam nítidos e ~60% menores
        from PIL import Image
        import io
        im = Image.open(p).convert("RGB")
        buf = io.BytesIO()
        im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(buf, "PNG", optimize=True)
        src = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
    elif embed:
        mime = mimetypes.guess_type(p.name)[0] or "image/png"
        src = f"data:{mime};base64," + base64.b64encode(p.read_bytes()).decode()
    else:
        src = "../" + Path(item["arquivo"]).as_posix()  # relatórios ficam em docs/relatorios/<data>/
    cap = item["legenda"]
    return (f'<div style="margin:8px 0 20px 0;"><img src="{src}" alt="{html.escape(cap)}" '
            f'style="max-width:100%; border:1px solid #d9f0e0; border-radius:4px;">'
            f'<div style="font-size:12.5px; color:#5f7d68; margin-top:4px;">{cap}</div></div>')


def badge(st):
    label, bg, fg = STATUS[st]
    return (f'<span style="background:{bg}; color:{fg}; font-weight:700; font-size:12px; '
            f'padding:3px 8px; border-radius:4px; white-space:nowrap;">{label}</span>')


def section(tag, titulo, corpo):
    return f'''
  <div style="border-bottom:1px solid #d9f0e0;">
    <div style="background:{GREEN}; background-image:linear-gradient(90deg,#14532d 0%,#156c36 55%,#15803d 100%); color:#fff; padding:24px 34px; display:flex; align-items:center; gap:16px;">
      <span style="background:#dcf5e3; color:{GREEN}; font-weight:700; font-size:12px; padding:5px 9px; border-radius:4px; letter-spacing:0.08em;">{tag}</span>
      <h1 style="margin:0; font-size:22px; font-weight:700;">{titulo}</h1>
    </div>
    <div style="padding:34px;">{corpo}</div>
  </div>
'''


def bar(t):
    return f'<p style="background:{GREEN}; color:#fff; border-radius:4px; font-size:16px; font-weight:700; margin:0 0 12px 0; padding:8px 12px;">{t}</p>'


def ol(itens):
    return ('<ol style="margin:7px 0 0 0; padding-left:24px; font-size:14px;">'
            + "".join(f'<li style="margin-bottom:3px;">{i}</li>' for i in itens) + "</ol>")


DUV_STATUS = {
    "respondida": ("Respondida pelo acervo", "#dcf5e3", "#14532d"),
    "parcial": ("Parcial", "#fdf0d2", "#7a4b00"),
    "perguntar": ("Perguntar ao P.O.", "#fde2e2", "#991b1b"),
    "outro": ("Operacional", "#e5e7eb", "#4b5563"),
}


def inline(t):
    t = html.escape(t)
    t = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)
    return re.sub(r"`([^`]+)`", r"<code>\1</code>", t)


def campo_html(valor):
    linhas = [l for l in valor.split("\n") if l.strip()]
    passos = [re.sub(r"^\s*\d+\.\s*", "", l) for l in linhas if re.match(r"^\s*\d+\.\s", l)]
    if passos and len(passos) == len(linhas):
        return ol([inline(x) for x in passos])
    return "<br>".join(inline(l.strip()) for l in linhas)


def duvidas_html(grupos):
    cont = {}
    for g in grupos:
        for i in g["itens"]:
            cont[i["status"]] = cont.get(i["status"], 0) + 1
    cards = "".join(
        f'<div style="flex:1; min-width:150px; background:{DUV_STATUS[k][1]}; border-radius:4px; padding:14px 16px;">'
        f'<div style="font-size:24px; font-weight:700; color:{DUV_STATUS[k][2]};">{cont[k]}</div>'
        f'<div style="font-size:13px; color:{DUV_STATUS[k][2]};">{DUV_STATUS[k][0]}</div></div>'
        for k in ("respondida", "parcial", "perguntar", "outro") if k in cont)
    out = ('<p style="font-size:14px; margin:0 0 14px 0;">Cada dúvida do dia foi conferida no acervo de HUs (MCP <code>hu-generator-suas</code>). '
           'Abaixo, para cada uma: o contexto, o que aconteceu, o que o acervo diz, como reproduzir no HML e o que não foi executado.</p>'
           f'<div style="display:flex; flex-wrap:wrap; gap:14px; margin-bottom:8px;">{cards}</div>')
    for g in grupos:
        out += f'<div style="font-weight:700; color:{GREEN}; font-size:17px; margin:30px 0 10px 0; border-bottom:2px solid #d9f0e0; padding-bottom:4px;">{g["titulo"]}</div>'
        ult = None
        for i in g["itens"]:
            if i["grupo"] and i["grupo"] != ult:
                ult = i["grupo"]
                out += f'<div style="font-weight:700; color:#5f7d68; font-size:13.5px; margin:16px 0 6px 0;">{html.escape(ult)}</div>'
            label, bg, fg = DUV_STATUS[i["status"]]
            corpo = ""
            for k, v in i["campos"]:
                if k.lower() == "status":
                    corpo += f'<div style="font-size:13.5px; margin:0 0 8px 0;"><b style="color:{fg};">Status:</b> {inline(v)}</div>'
                    continue
                dest = k.lower().startswith("pergunta")
                corpo += (f'<div style="font-size:13.5px; margin:0 0 8px 0;{" background:#fff7ed; border-left:3px solid #b45309; padding:6px 10px;" if dest else ""}">'
                          f'<b style="color:{GREEN};">{html.escape(k)}:</b> {campo_html(v)}</div>')
            out += (f'<div style="border:1px solid #d9f0e0; border-radius:6px; padding:14px 18px; margin:0 0 12px 0;">'
                    f'<div style="display:flex; gap:10px; align-items:flex-start; margin-bottom:8px;">'
                    f'<span style="background:{bg}; color:{fg}; font-weight:700; font-size:12px; padding:3px 8px; border-radius:4px; white-space:nowrap;">{label}</span>'
                    f'<div style="font-weight:700; font-size:14.5px;">{html.escape(i["titulo"])}</div></div>{corpo}</div>')
    return out


def contexto_html(d):
    """Seção 'O QUE SERÁ TESTADO': história de usuário e CAs literais do documento da HU anexado no GLPI
    (campo `contexto_md` do JSON, caminho relativo a docs/relatorios/). Fica separada do resumo."""
    t = (REL / d["contexto_md"]).read_text(encoding="utf8")
    h = re.search(r"^## Hist[óo]rias? de usu[áa]rio\n(.*?)(?=^## )", t, re.S | re.M)
    m = re.search(r"^## Critérios de aceite\n(.*?)(?=^## )", t, re.S | re.M)
    out = (f'<p style="font-size:14px; margin:0 0 14px 0;">Texto da HU #{d["hu"]} como está no chamado do GLPI. '
           'É o que o P.O. combinou; o resultado de cada critério está na seção seguinte.</p>')
    if h:
        out += bar("História de usuário") + f'<div style="background:#eafcf0; border:1px solid #cdeed7; border-radius:4px; padding:14px 18px; font-size:14px; margin-bottom:24px;">{campo_html(h.group(1).strip())}</div>'
    out += bar("Critérios de aceite (CA)")
    blocos = re.split(r"^(?=\*\*(?:CA\d+\s*—|Parte\b))", m.group(1), flags=re.M) if m else []
    for b in blocos:
        mm = re.match(r"\*\*(CA\d+)\s*—\s*(.+?)\*\*\n?(.*)", b.strip(), re.S)
        if not mm:
            continue
        cid, tit, corpo = mm.groups()
        corpo = re.sub(r"\n(?=(Dado|Quando|Então|E |Mas ))", "\n", corpo.strip())
        linhas = "".join(
            f'<div style="margin:2px 0;">{re.sub(r"^(Dado|Quando|Então|E|Mas)\\b", lambda x: "<b style=\'color:" + GREEN + ";\'>" + x.group(1) + "</b>", inline(l.strip()))}</div>'
            for l in re.sub(r"\n(?!(Dado|Quando|Então|E |Mas ))", " ", corpo).split("\n") if l.strip())
        out += (f'<div style="border:1px solid #d9f0e0; border-radius:6px; padding:12px 16px; margin:0 0 10px 0;">'
                f'<div style="font-weight:700; font-size:14.5px; margin-bottom:6px;"><span style="color:{GREEN};">{cid}</span> — {inline(tit)}</div>'
                f'<div style="font-size:13.5px;">{linhas}</div></div>')
    return out


def parciais_html(d):
    """Seção 'PARCIAIS': cada critério parcial/não executado com o texto do CA e o motivo registrado."""
    cas = {}
    if d.get("contexto_md"):
        t = (REL / d["contexto_md"]).read_text(encoding="utf8")
        m = re.search(r"^## Critérios de aceite\n(.*?)(?=^## )", t, re.S | re.M)
        for b in re.split(r"^(?=\*\*(?:CA\d+\s*—|Parte\b))", m.group(1) if m else "", flags=re.M):
            mm = re.match(r"\*\*(CA\d+)\s*—\s*(.+?)\*\*\n?(.*)", b.strip(), re.S)
            if mm:
                cas[mm.group(1)] = (mm.group(2), re.sub(r"\s*\n\s*(?!(Dado|Quando|Então|E |Mas ))", " ", mm.group(3).strip()))
    sel = [c for c in d["criterios"] if c["status"] in ("parcial", "nao_executado", "falhou")]
    out = (f'<p style="font-size:14px; margin:0 0 14px 0;">{len(sel)} critérios não ficaram como "Passou". Para cada um: o que o CA pede, '
           'o motivo registrado e o que falta para fechar.</p>')
    for c in sel:
        tit, corpo = cas.get(c["id"], ("", ""))
        label, bg, fg = STATUS[c["status"]]
        linhas = "".join(f'<div style="margin:2px 0;">{inline(l)}</div>' for l in re.split(r"\s+(?=(?:Dado|Quando|Então|E) )", corpo) if l.strip())
        out += (f'<div style="border:1px solid #d9f0e0; border-radius:6px; padding:14px 18px; margin:0 0 12px 0;">'
                f'<div style="display:flex; gap:10px; align-items:flex-start; margin-bottom:8px;">{badge(c["status"])}'
                f'<div style="font-weight:700; font-size:14.5px;"><span style="color:{GREEN};">{c["id"]}</span>{" — " + inline(tit) if tit else ""}</div></div>'
                + (f'<div style="font-size:13px; color:#5f7d68; margin:0 0 8px 0;"><b>O que o CA pede:</b>{linhas}</div>' if linhas else "")
                + f'<div style="font-size:13.5px; background:{bg}; border-radius:4px; padding:8px 12px;"><b style="color:{fg};">Por que não passou:</b> {c["obs"]}</div></div>')
    return out


def build(d, embed):
    cards = "".join(
        f'<div style="flex:1; min-width:150px; background:#f7fdf8; border:1px solid #e0f2e4; border-radius:4px; padding:14px 16px;">'
        f'<div style="font-size:24px; font-weight:700; color:{GREEN};">{n["valor"]}</div>'
        f'<div style="font-size:13px; color:#5f7d68;">{n["rotulo"]}</div></div>' for n in d.get("numeros", []))
    resumo = (f'<div style="margin-bottom:28px;">{bar("Status")}<div style="background:#eafcf0; border:1px solid #cdeed7; border-radius:4px; padding:16px 18px; font-size:15px;">{d["resumo"]}</div></div>'
              f'<div>{bar("Números do dia")}<div style="display:flex; flex-wrap:wrap; gap:14px;">{cards}</div></div>')

    rows = "".join(
        f'<tr><td style="padding:8px 10px; border:1px solid #e0f2e4; font-weight:700; white-space:nowrap;">{c["id"]}</td>'
        f'<td style="padding:8px 10px; border:1px solid #e0f2e4;">{badge(c["status"])}</td>'
        f'<td style="padding:8px 10px; border:1px solid #e0f2e4;">{c["obs"]}</td></tr>' for c in d["criterios"])
    tabela = ('<table style="border-collapse:collapse; width:100%; font-size:13.5px; margin:8px 0 18px 0;">'
              f'<tr style="background:{GREEN}; color:#fff;"><th style="padding:8px 10px; text-align:left;">Critério</th>'
              '<th style="padding:8px 10px; text-align:left;">Resultado</th><th style="padding:8px 10px; text-align:left;">Observação</th></tr>'
              + rows + "</table>")
    tabela = d.get("tabela_html") or tabela  # opcional: tabela própria (ex.: consolidado por segmento)

    po = ""
    for p in d.get("po", []):
        po += ('<div style="border:2px solid #b45309; background:#fff7ed; border-radius:6px; padding:18px 20px; margin:0 0 8px 0;">'
               f'<div style="font-weight:700; font-size:16px; color:#9a3412; margin-bottom:8px;">{p["titulo"]}</div>'
               f'<div style="font-size:14px; margin-bottom:8px;">{p["intro"]}</div>'
               '<ol style="font-size:14px; margin:0 0 10px 0; padding-left:22px;">'
               + "".join(f'<li style="margin-bottom:4px;">{i}</li>' for i in p.get("itens", [])) + "</ol>"
               + "".join(img(i, embed) for i in p.get("imagens", [])) + "</div>")

    cen = ""
    for c in d["cenarios"]:
        cen += f'<div style="font-weight:700; color:{GREEN}; font-size:15px; margin:22px 0 8px 0;">{c["titulo"]}</div>'
        for n, s in enumerate(c["passos"], 1):
            cen += f'<div style="margin-bottom:6px;"><div style="font-size:14px;"><b style="color:{GREEN};">Passo {n}.</b> {s["texto"]}</div>'
            cen += "".join(img(i, embed) for i in s.get("imagens", []))
            if s.get("saida"):
                cen += ('<div style="margin:8px 0 20px 0;">'
                        f'<div style="font-weight:700; color:{GREEN}; font-size:13.5px; margin-bottom:6px;">{s.get("saida_titulo", "Saída da execução")}</div>'
                        '<pre style="background:#0f2417; color:#d7f5e0; font-size:12px; line-height:1.5; padding:14px 16px; border-radius:4px; overflow:auto; white-space:pre-wrap;">'
                        + html.escape(s["saida"]) + "</pre></div>")
            cen += "</div>"
        r = c["resultado"]
        label, bg, fg = STATUS[r["status"]]
        cen += (f'<div style="background:{bg}; border-radius:4px; padding:8px 12px; font-size:14px; margin:4px 0 24px 0;">'
                f'<b style="color:{fg};">Resultado: {label}.</b> {r["texto"]}</div>')

    obs = "".join(
        f'<div style="margin-bottom:20px;"><div style="font-weight:700; color:{GREEN}; font-size:14.5px; margin-bottom:4px;">{g["titulo"]}</div>{ol(g["itens"])}</div>'
        for g in d.get("observacoes", []))

    corpo = section("RESUMO", d["titulo_resumo"], resumo)
    if d.get("contexto_md"):
        corpo += section("O QUE SERÁ TESTADO", f'Contexto da HU #{d["hu"]}: história e critérios de aceite do GLPI', contexto_html(d))
    corpo += section("RESULTADO", d.get("resultado_titulo", f'Critérios de aceite da HU #{d["hu"]} no HML'), tabela)
    if any(c["status"] != "passou" for c in d["criterios"]):
        corpo += section("PARCIAIS", "Critérios que não passaram por inteiro e o motivo de cada um", parciais_html(d))
    if po:
        corpo += section("PONTO PARA O P.O.", d.get("po_titulo", "Decisões de produto que afetaram os testes"), po)
    if d.get("duvidas"):
        corpo += section("DÚVIDAS", "Detalhamento de cada dúvida: contexto, acervo e como reproduzir", duvidas_html(d["duvidas"]))
    corpo += section("PASSO A PASSO", "Como cada cenário foi executado no HML, com os prints", cen)
    corpo += section("OBSERVAÇÕES", "O que não foi testado e o que merece atenção", obs)
    return (f'<!DOCTYPE html>\n<html lang="pt-BR">\n<head>\n<meta charset="UTF-8">\n<title>Relatório HU #{d["hu"]} — {d["data_br"]}</title>\n</head>\n'
            '<body style="font-family:Arial, sans-serif; background:#f3fbf5; color:#16281d; margin:0; padding:48px 20px; line-height:1.6;">\n'
            f'<div style="max-width:980px; margin:0 auto; background:#fff; border:1px solid #d9f0e0; overflow:hidden;">\n{corpo}\n</div>\n</body>\n</html>\n')


def main():
    d = json.loads(Path(sys.argv[1]).read_text(encoding="utf8"))
    if "--leve" in sys.argv:  # só a versão leve (imagens comprimidas embutidas)
        saida = REL / d["data_iso"]
        arq = saida / f'RELATORIO_HU-{d["hu"]}_{d["data_iso"]}_leve.html'
        arq.write_text(build(d, "leve"), encoding="utf8")
        print(f"OK: {arq.relative_to(ROOT)}")
        return
    base = f'RELATORIO_HU-{d["hu"]}_{d["data_iso"]}'
    if "--compacto" in sys.argv:  # arquivo único anexável, bem menor: imagens em PNG de 256 cores, mesmo tamanho em pixels
        saida = REL / d["data_iso"]
        (saida / f"{base}.html").write_text(build(d, "compacto"), encoding="utf8")
        print(f"OK: docs/relatorios/{d['data_iso']}/{base}.html (compacto)")
        return
    saida = REL / d["data_iso"]
    saida.mkdir(parents=True, exist_ok=True)
    (saida / f"{base}.html").write_text(build(d, True), encoding="utf8")
    (saida / f"{base}_links.html").write_text(build(d, False), encoding="utf8")
    print(f"OK: docs/relatorios/{d['data_iso']}/{base}.html e {base}_links.html")


if __name__ == "__main__":
    main()
