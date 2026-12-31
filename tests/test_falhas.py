"""Quando a INLOG ou o índice de uma cidade falha, o que já está guardado fica, e as outras cidades seguem."""
import datetime as dt
import json
import os

import pytest
from test_historico import Resposta, area, coletor, dias_locais, esperas, local, marca, pasta, publicado  # noqa: F401

HOJE = (dt.datetime.now(coletor.TZ) - dt.timedelta(hours=4)).date()


def ha(n):
    """O dia de n dias atrás, como a coleta conta (o dia vira às 04h)."""
    return (HOJE - dt.timedelta(days=n)).isoformat()


ONTEM, ANTEONTEM = ha(1), ha(2)
AGORA = coletor.time.time
FORA = Resposta(503, "fora do ar")
OUTRAS_ETAPAS = ("hoje_cidade", "trazer_dias_antigos", "pedidos_manuais", "regravar_bases", "recriptografar", "atualizar_pesos",
                 "refazer_medias", "atualizar_conclusao", "conferir_regravacao", "alertas")


def setores(n=10, pct=97):
    return [{"s": "10%02d" % k, "sit": "EXECUTADO", "pct": pct} for k in range(n)]


class Inlog:
    """montar() de mentira: responde bem, falha (None) ou devolve o dia vazio ([])."""

    def __init__(self, resposta=None):
        self.resposta, self.pedidos = resposta, []

    def montar(self, s, d, cad, at):
        self.pedidos.append((coletor.CID["slug"], d))
        r = self.resposta(coletor.CID["slug"], d) if callable(self.resposta) else self.resposta
        if r is None:
            coletor.falha("resposta inesperada da INLOG")
        return {"dia": d, "at": at, "ap": coletor.AP_V, "S": r}, []


@pytest.fixture
def inlog(area, publicado, monkeypatch):
    """Só o fechamento dos dias anteriores roda. Publicado: 130 dias fechados e ontem ainda em aberto, com 10 setores."""
    for slug in coletor.CIDADES:
        publicado[pasta(slug) + "index.json"] = {"dias": {ha(n): marca() for n in range(1, 131)}}
        publicado[pasta(slug) + "index.json"]["dias"][ONTEM] = em_aberto()
    for nome in OUTRAS_ETAPAS:
        monkeypatch.setattr(coletor, nome, lambda *a, **k: None)
    monkeypatch.setattr(coletor, "entrar", lambda: None)
    monkeypatch.setattr(coletor, "cad_cidade", lambda: {})
    i = Inlog()
    monkeypatch.setattr(coletor, "montar", i.montar)
    return i


def em_aberto(**mais):
    return dict({"s": "parcial", "m": 90, "n": 10, "i": 1, "v": 17.0, "rt": 1000, "ps": "x", "mx": coletor.MX_V}, **mais)


def mais_tarde(monkeypatch, minutos):
    """O relógio da coleta anda até tantos minutos depois do começo do teste."""
    monkeypatch.setattr(coletor.time, "time", lambda: AGORA() + minutos * 60)


def coleta(monkeypatch, vezes=1):
    for _ in range(vezes):
        monkeypatch.setattr(coletor, "_T0", coletor.time.time())
        coletor.main()


# ------------------------------------------------ o dia de ontem não some quando a INLOG falha no fechamento (18/12 de Trindade)
def test_ontem_continua_no_historico_quando_a_inlog_falha(area, inlog, monkeypatch):
    coleta(monkeypatch, 4)
    for slug in coletor.CIDADES:
        d = dias_locais(area, slug)
        assert (d[ONTEM]["s"], d[ONTEM]["m"], d[ONTEM]["n"]) == ("parcial", 90, 10), slug
        assert len(d) == 130


def test_ontem_fecha_quando_a_inlog_volta(area, inlog, monkeypatch):
    coleta(monkeypatch, 8)
    inlog.resposta = setores()
    coleta(monkeypatch)
    for slug in coletor.CIDADES:
        assert (dias_locais(area, slug)[ONTEM]["s"], dias_locais(area, slug)[ONTEM]["m"]) == ("final", 97), slug


def test_uma_tentativa_por_coleta_quando_a_inlog_falha(area, inlog, monkeypatch):
    for vez in (1, 2, 3):
        coleta(monkeypatch)
        assert inlog.pedidos.count(("jatai", ONTEM)) == vez and len(inlog.pedidos) == vez * len(coletor.CIDADES)


def test_ontem_devolvido_vazio_uma_vez_nao_apaga_o_que_foi_coletado(area, inlog, monkeypatch):
    inlog.resposta = []
    coleta(monkeypatch)
    assert dias_locais(area, "jatai")[ONTEM]["n"] == 10
    inlog.resposta = setores()
    coleta(monkeypatch)
    assert dias_locais(area, "jatai")[ONTEM]["s"] == "final"


def test_dia_sem_nenhuma_rota_fecha_vazio_como_sempre(area, inlog, publicado, monkeypatch):
    publicado[pasta("santa-vitoria") + "index.json"]["dias"][ONTEM] = em_aberto(n=0, m=None, i=0)
    inlog.resposta = lambda slug, d: [] if slug == "santa-vitoria" else setores()
    coleta(monkeypatch)
    assert dias_locais(area, "santa-vitoria")[ONTEM]["s"] == "vazio"


def test_dia_que_a_inlog_nao_devolve_mais_fecha_com_o_que_tem(area, inlog, publicado, monkeypatch):
    """De anteontem para trás, três coletas com falha bastam: não fica tentando para sempre nem segura os dias mais antigos."""
    idx = publicado[pasta("jatai") + "index.json"]["dias"]
    idx[ANTEONTEM] = em_aberto(t=200)
    idx[ha(3)] = em_aberto()
    inlog.resposta = lambda slug, d: setores() if d == ONTEM else None
    coleta(monkeypatch)
    d = dias_locais(area, "jatai")
    assert d[ONTEM]["s"] == "final"
    assert (d[ANTEONTEM]["s"], d[ANTEONTEM]["m"], d[ANTEONTEM]["ps"]) == ("final", 90, "x")
    coleta(monkeypatch, 2)
    assert dias_locais(area, "jatai")[ha(3)]["s"] == "parcial"
    coleta(monkeypatch)
    assert (dias_locais(area, "jatai")[ha(3)]["s"], dias_locais(area, "jatai")[ha(3)]["m"]) == ("final", 90)
    inlog.pedidos.clear()
    coleta(monkeypatch, 2)
    assert inlog.pedidos == []


def test_dia_fechado_de_versao_anterior_nao_some_quando_a_inlog_falha(area, inlog, publicado, monkeypatch):
    publicado[pasta("jatai") + "index.json"]["dias"][ha(4)] = marca(v=16, m=88, n=10)
    inlog.resposta = lambda slug, d: setores() if d == ONTEM else None
    coleta(monkeypatch, 5)
    d = dias_locais(area, "jatai")[ha(4)]
    assert (d["s"], d["m"], d["n"]) == ("final", 88, 10)


def test_dia_que_nunca_teve_dados_desiste_depois_de_tres_falhas_como_sempre(area, inlog, publicado, monkeypatch):
    for slug in coletor.CIDADES:
        publicado[pasta(slug) + "index.json"]["dias"][ONTEM] = marca()
    del publicado[pasta("jatai") + "index.json"]["dias"][ha(9)]
    coleta(monkeypatch)
    d = dias_locais(area, "jatai")[ha(9)]
    assert (d["s"], d["re"]) == ("vazio", 1)


def test_setores_todos_aguardando_tambem_sao_um_dia_vazio(area, inlog, monkeypatch):
    inlog.resposta = [dict(x, sit="AGUARDANDO", pct=0) for x in setores()]
    coleta(monkeypatch, 4)
    v = dias_locais(area, "jatai")[ONTEM]
    assert (v["s"], v["m"], v["n"]) == ("parcial", 90, 10)


def test_domingo_so_com_setor_fora_da_programacao_nao_some(area, inlog, publicado, monkeypatch):
    """Quase todo domingo de Timóteo: há coleta, mas nenhum setor da programação (n = 0)."""
    idx = {"dias": {ONTEM: em_aberto(n=0, m=None)}}
    coletor.usar_cidade("timoteo")
    coletor.guardar_dia({"dia": ONTEM, "S": [dict(x, fp=1) for x in setores(2)]}, "parcial", idx)
    publicado[pasta("timoteo") + "index.json"]["dias"][ONTEM] = idx["dias"][ONTEM]
    assert idx["dias"][ONTEM]["n"] == 0
    inlog.resposta = []
    coleta(monkeypatch)
    assert dias_locais(area, "timoteo")[ONTEM]["s"] == "parcial"
    inlog.resposta = lambda slug, d: [dict(x, fp=1) for x in setores(2)]
    coleta(monkeypatch)
    assert dias_locais(area, "timoteo")[ONTEM]["s"] == "final"


def test_domingo_fechado_nao_some_quando_e_refeito_e_a_inlog_devolve_vazio(area, inlog, publicado, monkeypatch):
    for slug in coletor.CIDADES:
        publicado[pasta(slug) + "index.json"]["dias"][ONTEM] = marca()
    publicado[pasta("timoteo") + "index.json"]["dias"][ha(9)] = marca(n=0, m=None, rf=1)
    inlog.resposta = []
    monkeypatch.setattr(coletor, "conferir_tudo", lambda *a: 0)
    coletor.main_refazer()
    assert dias_locais(area, "timoteo")[ha(9)]["s"] == "final"


def grade_de(slug, *percentuais):
    """A grade da INLOG com um setor da cidade para cada percentual (sem nenhum: a cidade não veio)."""
    return {"Data": {"Data": [{"MacroSetor": coletor.CIDADES[slug]["chave"] + " - DOMICILIAR", "Setor": "10%02d - TESTE" % k, "PorcentagemRound": p}
                              for k, p in enumerate(percentuais)]}}


@pytest.mark.parametrize("percentuais, fica", [((0, 0), "vazio"), ((0, 40), "parcial"), ((), "parcial")])
def test_coleta_que_a_regra_do_fechamento_recusa_nao_e_falha_da_inlog(area, inlog, publicado, monkeypatch, percentuais, fica):
    """Ao vivo, 30 pontos de GPS bastam para um setor sem controle entrar; no fechamento são 120. Se era a única rota do dia,
    ele fecha vazio, como sempre: a grade é a mesma da última coleta e nunca teve percentual."""
    coletor.usar_cidade("jatai")
    assinatura = coletor.assin_pct(grade_de("jatai", 0, 0)["Data"]["Data"])
    publicado[pasta("jatai") + "index.json"]["dias"][ONTEM] = em_aberto(n=1, m=24, ps=assinatura)
    monkeypatch.setitem(coletor._RESP, coletor.GRID.format(d=ONTEM), grade_de("jatai", *percentuais))
    inlog.resposta = lambda slug, d: [dict(x, sit="AGUARDANDO", pct=0) for x in setores(2)] if slug == "jatai" else setores()
    coleta(monkeypatch)
    assert dias_locais(area, "jatai")[ONTEM]["s"] == fica


class SessaoFora:
    """A INLOG fora do ar para uma consulta: sem resposta (None) ou com um código de erro."""

    def __init__(self, status=None, corpo=None):
        self.status, self.corpo = status, corpo

    def get(self, url, **k):
        if self.status is None:
            raise coletor.requests.ConnectionError("sem resposta")
        r = Resposta(self.status, self.corpo)
        r.text = str(self.corpo)
        return r


@pytest.mark.parametrize("setores_no_indice", [1, 0], ids=["noturno", "diurno, que sai do painel à meia-noite"])
@pytest.mark.parametrize("sessao", [SessaoFora(), SessaoFora(500, "<html>"), SessaoFora(500, {"Message": "erro"})], ids=["sem resposta", "500", "500 com json"])
def test_coleta_so_pelo_gps_nao_some_quando_uma_consulta_falha_no_fechamento(area, inlog, publicado, monkeypatch, sessao, setores_no_indice):
    """Feriado: um setor sem controle, visto só pelo GPS. No fechamento a grade é a mesma, mas a consulta das passagens falha.
    montar() segue sem o setor, e sem ele o dia parece vazio."""
    coletor.usar_cidade("jatai")
    g = grade_de("jatai", 0, 0)
    publicado[pasta("jatai") + "index.json"]["dias"][ONTEM] = em_aberto(n=setores_no_indice, m=99 * setores_no_indice, ps=coletor.assin_pct(g["Data"]["Data"]))
    monkeypatch.setitem(coletor._RESP, coletor.GRID.format(d=ONTEM), g)
    inlog.resposta = lambda slug, d: [dict(x, sit="AGUARDANDO", pct=0) for x in setores(2)] if slug == "jatai" else setores()

    def montar(s, d, cad, at):
        if coletor.CID["slug"] == "jatai":
            try:
                for bloco in coletor.pegar_json(sessao, "https://inlog/passagens"):
                    bloco.get("Historico")
            except (SystemExit, Exception):
                pass
        return inlog.montar(s, d, cad, at)
    monkeypatch.setattr(coletor, "montar", montar)
    coleta(monkeypatch)
    assert dias_locais(area, "jatai")[ONTEM]["s"] == "parcial"
    monkeypatch.setattr(coletor, "montar", inlog.montar)
    inlog.resposta = setores(1, 99)
    mais_tarde(monkeypatch, 31)
    coleta(monkeypatch)
    v = dias_locais(area, "jatai")[ONTEM]
    assert v["s"] == "final" and "tg" not in v


@pytest.mark.parametrize("em_lote", [False, True], ids=["uma por vez", "em lote antes"])
@pytest.mark.parametrize("sessao, falhas", [(SessaoFora(), 1), (SessaoFora(500, "<html>"), 1), (SessaoFora(500, {"Message": "erro"}), 1), (SessaoFora(200, []), 0)],
                         ids=["sem resposta", "500", "500 com json", "vazia mas certa"])
def test_consulta_que_a_inlog_nao_respondeu_e_contada(monkeypatch, sessao, falhas, em_lote):
    """As passagens são baixadas em lote e lidas depois: um erro 500 com texto válido não pode passar por resposta."""
    monkeypatch.setattr(coletor, "_RESP", {})
    url, antes = "https://inlog/passagens", coletor._CONS["f"]
    if em_lote:
        coletor.buscar_varios(sessao, [url])
    try:
        coletor.pegar_json(sessao, url)
    except (SystemExit, Exception):
        pass
    assert coletor._CONS["f"] - antes == falhas


def test_alarme_que_a_inlog_recusa_nao_e_consultado_em_toda_coleta(tmp_path, monkeypatch):
    """Alarme sem posição: a INLOG responde com erro. Se fosse pedido de novo a cada 5 minutos, tomaria a vez dos novos."""
    arq = tmp_path / "locais.json"
    arq.write_text("{}")
    monkeypatch.setattr(coletor, "LOCAL_ARQ", str(arq))
    monkeypatch.setattr(coletor, "CACHE", str(tmp_path))
    monkeypatch.setattr(coletor, "_RESP", {})
    pedidos, sessao = [], SessaoFora(500, {"Message": "erro"})
    responde = sessao.get
    sessao.get = lambda url, **k: (pedidos.append(url), responde(url, **k))[1]
    for _ in range(3):
        coletor.localizar_alarmes(sessao, [[7, 1000, 0, 0, 0]], lambda k: None)
    assert len(pedidos) == 1


@pytest.mark.parametrize("corpo, falhas", [({"Message": "erro"}, 1), ([], 0), (None, 0)], ids=["objeto", "lista vazia", "nada"])
def test_erro_da_inlog_com_codigo_de_sucesso_e_contado(monkeypatch, corpo, falhas):
    """Rota e passagens são listas. Outra coisa no lugar é erro, mesmo com o código 200."""
    monkeypatch.setattr(coletor, "_RESP", {})
    antes = coletor._CONS["f"]
    if falhas:
        with pytest.raises(RuntimeError):
            coletor.pegar_lista(SessaoFora(200, corpo), "https://inlog/rota")
    else:
        assert coletor.pegar_lista(SessaoFora(200, corpo), "https://inlog/rota") == []
    monkeypatch.setattr(coletor, "urls_passagens", lambda *a: ["https://inlog/passagens"])
    try:
        assert coletor.passagens(SessaoFora(200, corpo), {}, ONTEM) == []
    except RuntimeError:
        assert falhas
    assert coletor._CONS["f"] - antes == 2 * falhas


def test_erro_no_lugar_da_rota_programada_e_contado(monkeypatch):
    """Sem a rota, o setor só visto pelo GPS nem chega a ser procurado."""
    monkeypatch.setattr(coletor, "_RESP", {})
    antes = coletor._CONS["f"]
    with pytest.raises(RuntimeError):
        coletor.rota_inlog(SessaoFora(200, {"Message": "erro"}), "1", ONTEM, False)
    assert coletor._CONS["f"] > antes


@pytest.mark.parametrize("demora, esperado", [(100, 4), (900, 1)], ids=["falha rápida", "consultas presas"])
def test_dia_com_consulta_sem_resposta_espera_para_nao_atrasar_as_coletas(area, inlog, publicado, monkeypatch, demora, esperado):
    """O GPS da INLOG preso até o tempo limite: cada tentativa leva minutos, e o painel das 12 cidades só sai no fim da coleta."""
    publicado[pasta("jatai") + "index.json"]["dias"][ONTEM] = em_aberto(n=0, m=None, i=0)
    inlog.resposta = lambda slug, d: [dict(x, sit="AGUARDANDO", pct=0) for x in setores(2)] if slug == "jatai" else setores()
    relogio = [coletor.time.time()]
    monkeypatch.setattr(coletor.time, "time", lambda: relogio[0])

    def montar(s, d, cad, at):
        if coletor.CID["slug"] == "jatai":
            relogio[0] += demora
            with pytest.raises(coletor.requests.ConnectionError):
                coletor.pegar_json(SessaoFora(), "https://inlog/passagens")
        return inlog.montar(s, d, cad, at)
    monkeypatch.setattr(coletor, "montar", montar)
    tentativas = []
    for _ in range(24):   # duas horas de coletas
        relogio[0] += 300
        inlog.pedidos.clear()
        coleta(monkeypatch)
        tentativas.append(inlog.pedidos.count(("jatai", ONTEM)))
    assert sum(tentativas) == esperado and max(tentativas) == 1   # uma a cada meia hora, ou dez vezes o tempo que a tentativa levou
    assert all(dias_locais(area, slug)[ONTEM]["s"] == "final" for slug in coletor.CIDADES if slug != "jatai")
    assert dias_locais(area, "jatai")[ONTEM]["s"] == "parcial"


def test_dia_sem_coleta_que_a_inlog_nunca_responde_inteiro_fecha_vazio(area, inlog, publicado, monkeypatch):
    """Ninguém viu coleta nesse dia, e uma consulta dele falha sempre: é tentado o dia seguinte todo e depois fica sem coleta."""
    publicado[pasta("jatai") + "index.json"]["dias"][ANTEONTEM] = em_aberto(n=0, m=None, i=0)

    def montar(s, d, cad, at):
        if (coletor.CID["slug"], d) == ("jatai", ANTEONTEM):
            with pytest.raises(coletor.requests.ConnectionError):
                coletor.pegar_json(SessaoFora(), "https://inlog/rota")
            return inlog.montar(s, d, cad, at)[0] | {"S": [dict(x, sit="AGUARDANDO", pct=0) for x in setores(2)]}, []
        return inlog.montar(s, d, cad, at)
    inlog.resposta = setores()
    monkeypatch.setattr(coletor, "montar", montar)
    coleta(monkeypatch)
    mais_tarde(monkeypatch, 31)
    coleta(monkeypatch)
    assert dias_locais(area, "jatai")[ANTEONTEM]["s"] == "parcial"
    mais_tarde(monkeypatch, 62)
    coleta(monkeypatch)
    v = dias_locais(area, "jatai")[ANTEONTEM]
    assert v["s"] == "vazio" and "t" not in v and "tg" not in v
    inlog.pedidos.clear()
    mais_tarde(monkeypatch, 93)
    coleta(monkeypatch, 2)
    assert inlog.pedidos == []


def test_dia_fechado_so_com_coleta_pelo_gps_nao_some_quando_e_refeito(area, inlog, publicado, monkeypatch):
    """Dia fechado de uma versão anterior, com coleta só pelo GPS (a grade nunca teve percentual), que agora volta sem nada."""
    coletor.usar_cidade("jatai")
    g = grade_de("jatai", 0, 0)
    publicado[pasta("jatai") + "index.json"]["dias"][ONTEM] = marca()
    publicado[pasta("jatai") + "index.json"]["dias"][ha(4)] = marca(v=16, n=2, ps=coletor.assin_pct(g["Data"]["Data"]))
    monkeypatch.setitem(coletor._RESP, coletor.GRID.format(d=ha(4)), g)
    inlog.resposta = lambda slug, d: [dict(x, sit="AGUARDANDO", pct=0) for x in setores(2)] if slug == "jatai" else setores()
    coleta(monkeypatch)
    assert dias_locais(area, "jatai")[ha(4)]["s"] == "final"


def test_grade_igual_com_percentual_e_montagem_vazia_e_falha(area, inlog, publicado, monkeypatch):
    """A grade responde, mas as consultas de cada setor voltam sem nada: o dia que tinha 60% não pode fechar vazio."""
    coletor.usar_cidade("jatai")
    g = grade_de("jatai", 60, 0)
    publicado[pasta("jatai") + "index.json"]["dias"][ONTEM] = em_aberto(ps=coletor.assin_pct(g["Data"]["Data"]))
    monkeypatch.setitem(coletor._RESP, coletor.GRID.format(d=ONTEM), g)
    inlog.resposta = [dict(x, sit="AGUARDANDO", pct=0) for x in setores(2)]
    coleta(monkeypatch)
    assert dias_locais(area, "jatai")[ONTEM]["s"] == "parcial"


def test_falha_de_ontem_nao_deixa_contagem_e_o_dia_fechado_com_o_que_tem_sai_limpo(area, inlog, publicado, monkeypatch):
    """A versão de antes lê a contagem de ontem como "desistir do dia"; e, no dia fechado, ela gastaria as tentativas de um pedido."""
    publicado[pasta("jatai") + "index.json"]["dias"][ANTEONTEM] = em_aberto()
    inlog.resposta = lambda slug, d: setores() if (slug, d) == ("jatai", ONTEM) else None
    coleta(monkeypatch, 4)
    d = dias_locais(area, "jatai")
    assert d[ANTEONTEM]["s"] == "final" and "t" not in d[ANTEONTEM]
    assert dias_locais(area, "trindade")[ONTEM]["s"] == "parcial" and "t" not in dias_locais(area, "trindade")[ONTEM]


@pytest.mark.parametrize("ruim", ["trindade", "jatai", "valparaiso"])
def test_cidade_que_falha_nao_gasta_o_tempo_das_outras(area, inlog, monkeypatch, ruim):
    """Fechamento recusado para uma cidade o dia todo, e cada tentativa come o tempo que sobra da coleta."""
    relogio = [coletor.time.time() // 300 * 300]
    monkeypatch.setattr(coletor.time, "time", lambda: relogio[0])

    def montar(slug, d):
        if (slug, d) == (ruim, ONTEM):
            relogio[0] += 60
            return None
        relogio[0] += 20
        return setores()
    inlog.resposta = montar
    for rodada in range(12):
        relogio[0] = (relogio[0] // 300 + 1) * 300
        monkeypatch.setattr(coletor, "_T0", relogio[0] - 150)   # os 200 s de sempre, 150 deles gastos com o dia de hoje
        coletor.main()
    assert [slug for slug in coletor.CIDADES if dias_locais(area, slug)[ONTEM]["s"] != "final"] == [ruim]


# ------------------------------------------------ o dia de hoje e o que cada dia guarda, quando a INLOG devolve a cidade vazia
def test_o_dia_de_hoje_nao_e_apagado_quando_a_inlog_devolve_a_cidade_vazia(area, publicado, esperas, monkeypatch):
    dia, resposta = HOJE.isoformat(), [setores()]
    monkeypatch.setattr(coletor, "montar", lambda s, d, cad, at: ({"dia": d, "at": at, "S": [dict(x) for x in resposta[0]]}, []))
    coletor.usar_cidade("jatai")
    agora = dt.datetime.now(coletor.TZ)
    coletor.hoje_cidade(None, dia, agora)
    painel = (area / "docs/c/jatai/dados.enc.json").read_text()
    resposta[0] = []
    with pytest.raises(RuntimeError):
        coletor.hoje_cidade(None, dia, agora)
    assert dias_locais(area, "jatai")[dia]["n"] == 10 and len(coletor.abrir_dia(dia)["S"]) == 10
    assert (area / "docs/c/jatai/dados.enc.json").read_text() == painel   # o site continua com a última coleta boa


def test_cidade_sem_programacao_hoje_segue_com_o_painel_vazio(area, publicado, esperas, monkeypatch):
    dia = HOJE.isoformat()
    monkeypatch.setattr(coletor, "montar", lambda s, d, cad, at: ({"dia": d, "at": at, "S": []}, []))
    coletor.usar_cidade("jatai")
    for _ in range(2):
        coletor.hoje_cidade(None, dia, dt.datetime.now(coletor.TZ))
    assert dias_locais(area, "jatai")[dia]["n"] == 0


@pytest.fixture
def dia_completo(area, publicado, monkeypatch):
    """Ontem de Jataí, fechado, com peso e horários do motorista; a INLOG responde com a grade que o teste puser."""
    coletor.usar_cidade("jatai")
    dados = {"dia": ONTEM, "ph": "p1", "ap": coletor.AP_V, "S": [dict(x, peso=9000, pv=[1], fs="10:00", cg="11:00") for x in setores(2)]}
    arq = area / "d.json"
    coletor.criptografar(json.dumps(dados).encode(), str(arq), True)
    publicado[pasta("jatai") + ONTEM + ".enc.json"] = json.loads(arq.read_text())
    publicado[pasta("jatai") + "index.json"] = {"dias": {ONTEM: marca(p=18000, ph="p1", pd=1, ps=coletor.assin_pct(grade_de("jatai", 97, 97)["Data"]["Data"]))}}
    g = {"grade": grade_de("jatai")}
    monkeypatch.setattr(coletor, "_T0", coletor.time.time())
    monkeypatch.setattr(coletor, "buscar_varios", lambda *a, **k: None)
    monkeypatch.setattr(coletor, "pegar_json", lambda s, url: g["grade"])
    return g


SEM_NADA = pytest.mark.parametrize("percentuais", [(), (0, 0)], ids=["sem as linhas da cidade", "todas aguardando"])


@SEM_NADA
def test_peso_guardado_fica_quando_a_inlog_devolve_o_dia_vazio(area, dia_completo, publicado, percentuais):
    dia_completo["grade"] = grade_de("jatai", *percentuais)
    coletor.atualizar_pesos(None, HOJE.isoformat())
    coletor.usar_cidade("jatai")
    assert [x["peso"] for x in coletor.abrir_dia(ONTEM)["S"]] == [9000, 9000]
    v = coletor.indice_hist()["dias"][ONTEM]
    assert v["p"] == 18000 and "rf" not in v


def test_peso_retirado_na_inlog_sai_do_dia(area, dia_completo, publicado):
    """O dia veio inteiro e sem a pesagem: alguém a tirou na INLOG."""
    dia_completo["grade"] = grade_de("jatai", 97, 97)
    for x in dia_completo["grade"]["Data"]["Data"]:
        x["CodigoSetorRealizado"] = 7
    coletor.atualizar_pesos(None, HOJE.isoformat())
    coletor.usar_cidade("jatai")
    assert coletor.indice_hist()["dias"][ONTEM]["p"] == 0


@SEM_NADA
def test_horarios_do_motorista_ficam_quando_a_inlog_devolve_o_dia_vazio(area, dia_completo, percentuais):
    dia_completo["grade"] = grade_de("jatai", *percentuais)
    with pytest.raises(RuntimeError):
        coletor.complementar_apontamentos(None, ONTEM, HOJE.isoformat())
    assert [(x["fs"], x["cg"]) for x in coletor.abrir_dia(ONTEM)["S"]] == [("10:00", "11:00")] * 2


@pytest.mark.parametrize("resposta, tentativas, depois", [(None, 5, 5), ([], 3, 3)], ids=["consulta recusada", "dia devolvido vazio"])
def test_dia_que_o_processo_de_fundo_nao_consegue_refazer_espera_seis_horas(area, dia_completo, publicado, monkeypatch, resposta, tentativas, depois):
    """O caso de 18/12: a grade responde (com outro percentual), mas uma consulta do dia é sempre recusada, ou o dia vem sem nada."""
    dia_completo["grade"] = grade_de("jatai", 97, 100)
    monkeypatch.setattr(coletor, "entrar", lambda: None)
    monkeypatch.setattr(coletor, "conferir_tudo", lambda *a: 0)
    monkeypatch.setattr(coletor, "acordar_fundo", lambda: None)
    inlog = Inlog(resposta)
    monkeypatch.setattr(coletor, "montar", inlog.montar)
    relogio = [coletor.time.time()]
    monkeypatch.setattr(coletor.time, "time", lambda: relogio[0])

    def horas(n):
        inlog.pedidos.clear()
        for _ in range(n * 12):   # uma coleta e um processo de fundo a cada 5 minutos
            relogio[0] += 300
            monkeypatch.setattr(coletor, "_T0", relogio[0])
            monkeypatch.setattr(coletor, "FUNDO", [False])
            coletor.atualizar_pesos(None, HOJE.isoformat())
            coletor.main_refazer()
        return len(inlog.pedidos)
    assert horas(5) == tentativas   # e uma pausa
    assert horas(5) == depois
    inlog.resposta = setores(2, 100)
    assert horas(5) == 1   # a INLOG voltou: o dia é refeito, uma vez só
    v = dias_locais(area, "jatai")[ONTEM]
    assert v["m"] == 100 and "tf" not in v


# ------------------------------------------------ o índice de uma cidade fora do ar não segura as outras
def grade(pct=50):
    return {"Data": {"Data": [{"MacroSetor": c["chave"] + " - DOMICILIAR", "Setor": "1001 - TESTE", "PorcentagemRound": pct}
                              for c in coletor.CIDADES.values()]}}


@pytest.fixture
def sem_ariquemes(area, publicado, esperas, monkeypatch):
    """Execução nova: nada no disco, e o índice de Ariquemes não abre. As outras 11 têm só ontem no histórico."""
    for slug in coletor.CIDADES:
        publicado[pasta(slug) + "index.json"] = {"dias": {ONTEM: marca(rt=1000), ha(9): marca(rt=1000)}}
    certo = publicado[pasta("ariquemes") + "index.json"]
    publicado[pasta("ariquemes") + "index.json"] = FORA
    monkeypatch.setattr(coletor, "_T0", coletor.time.time())
    monkeypatch.setattr(coletor, "buscar_varios", lambda *a, **k: None)
    monkeypatch.setattr(coletor, "pegar_json", lambda s, url: grade())
    monkeypatch.setattr(coletor, "cad_cidade", lambda: {})
    monkeypatch.setattr(coletor, "abrir_dia", lambda d: {"dia": d, "S": setores(pct=80)})
    return certo


SEM_ELA = [slug for slug in coletor.CIDADES if slug != "ariquemes"]


def test_pesos_das_outras_cidades_seguem(area, sem_ariquemes):
    coletor.atualizar_pesos(None, HOJE.isoformat())
    assert all(dias_locais(area, slug)[ONTEM].get("rf") == 1 for slug in SEM_ELA)   # percentual mudou na INLOG: marcado para refazer
    assert not local(area, "ariquemes").exists()


def test_medias_das_outras_cidades_seguem(area, sem_ariquemes, publicado):
    for slug in SEM_ELA:
        publicado[pasta(slug) + "index.json"]["dias"][ONTEM]["mx"] = 1
    coletor.refazer_medias(HOJE.isoformat())
    assert all(dias_locais(area, slug)[ONTEM]["m"] == 80 for slug in SEM_ELA)
    assert not local(area, "ariquemes").exists()


def test_horario_de_conclusao_das_outras_cidades_segue(area, sem_ariquemes, capsys):
    coletor.atualizar_conclusao(HOJE.isoformat())
    base = lambda slug: area / "docs" / "c" / slug / "conclusao.enc.json"
    lidos = lambda slug: sorted(json.loads(coletor.decifrar(json.loads(base(slug).read_text()), [coletor.senha_cidade(slug)])[0])["d"])
    assert all(lidos(slug) == [ha(9), ONTEM] for slug in SEM_ELA)
    assert not base("ariquemes").exists()
    assert "22 dias lidos, faltam 0, 0 falhas" in capsys.readouterr().out


def test_troca_da_senha_segue_nas_outras_e_o_log_nao_diz_que_acabou(area, sem_ariquemes, publicado, monkeypatch, capsys):
    monkeypatch.setenv("SENHA_SITE_ANTIGA", "a de antes")
    for slug in SEM_ELA:
        for d in (ONTEM, ha(9)):
            arq = area / "x.json"
            coletor.criptografar(b"{}", str(arq), True, senha=coletor.senha_cidade(slug, "a de antes"), it=coletor.ITER_CIDADE)
            publicado[pasta(slug) + d + ".enc.json"] = json.loads(arq.read_text())
    coletor.recriptografar(1e9)
    coletor.conferir_regravacao()   # a marca k é a mesma nas duas senhas: é a conferência que acha os dias
    assert "22 dias do histórico regravados nesta rodada, 0 já estavam com a senha nova, 1 falhas" in capsys.readouterr().out


def test_pedido_de_uma_cidade_nao_segura_o_da_outra(area, sem_ariquemes, publicado, monkeypatch, capsys):
    arq = area / "manual.json"
    arq.write_text(json.dumps([{"id": "a", "cidade": "ariquemes", "de": ha(9), "ate": ONTEM}, {"id": "b", "cidade": "jatai", "de": ha(9), "ate": ha(9)}]))
    monkeypatch.setattr(coletor, "MANUAL_ARQ", str(arq))
    coletor.pedidos_manuais(HOJE.isoformat())
    assert dias_locais(area, "jatai")[ha(9)]["rf"] == 1
    publicado[pasta("ariquemes") + "index.json"] = sem_ariquemes
    coletor._FORA.clear()
    coletor.pedidos_manuais(HOJE.isoformat())
    assert dias_locais(area, "ariquemes")[ONTEM]["rf"] == 1 and "2 dias marcados" in capsys.readouterr().out


def test_processo_de_fundo_segue_com_as_outras_cidades(area, sem_ariquemes, publicado, monkeypatch):
    publicado[pasta("valparaiso") + "index.json"]["dias"][ha(9)]["rf"] = 1
    monkeypatch.setattr(coletor, "entrar", lambda: None)
    monkeypatch.setattr(coletor, "pegar_json", lambda s, url: {})
    monkeypatch.setattr(coletor, "montar", Inlog(setores(pct=71)).montar)
    coletor.main_refazer()
    d = dias_locais(area, "valparaiso")[ha(9)]
    assert d["m"] == 71 and "rf" not in d
    assert not local(area, "ariquemes").exists()


def test_conferencia_dos_dias_fechados_segue_com_as_outras_cidades(area, sem_ariquemes):
    assert coletor.conferir_fechados(None, HOJE.isoformat(), {}) == 11
    assert dias_locais(area, "valparaiso")[ha(9)]["rf"] == 1 and "rf" not in dias_locais(area, "valparaiso")[ONTEM]


def test_indice_que_acabou_de_falhar_nao_faz_cada_etapa_esperar_de_novo(area, sem_ariquemes, publicado, esperas, monkeypatch):
    coletor.usar_cidade("ariquemes")
    for _ in range(5):
        with pytest.raises(RuntimeError):
            coletor.indice_hist()
    assert sum(esperas) == 7   # só a primeira leitura esperou (2 s + 5 s)
    publicado[pasta("ariquemes") + "index.json"] = sem_ariquemes
    agora = coletor.time.time()
    monkeypatch.setattr(coletor.time, "time", lambda: agora + 300)
    with pytest.raises(RuntimeError):   # com o GitHub sem responder, cada tentativa custa um minuto: a coleta deixa para a rodada seguinte
        coletor.indice_hist()
    monkeypatch.setattr(coletor, "FUNDO", [True])
    assert ONTEM in coletor.indice_hist()["dias"]   # o processo de fundo dura até 20 minutos: tenta de novo depois de 4


@pytest.mark.parametrize("situacao, codigo", [("fora do ar", 1), ("nada para refazer", 3), ("ainda há dia para refazer", 0)])
def test_processo_de_fundo_volta_logo_quando_um_indice_nao_abriu(area, sem_ariquemes, publicado, monkeypatch, situacao, codigo):
    """O laço dorme 30 minutos com 3 (nada para refazer) e só 5 com 1: os dias pedidos podem estar na cidade que não abriu."""
    if situacao != "fora do ar":
        publicado[pasta("ariquemes") + "index.json"] = sem_ariquemes
    if situacao == "ainda há dia para refazer":
        sem_ariquemes["dias"][ha(9)]["rf"] = 1
    monkeypatch.setattr(coletor, "entrar", lambda: None)
    monkeypatch.setattr(coletor, "conferir_tudo", lambda *a: 0)
    monkeypatch.setattr(coletor, "montar", Inlog(None).montar)   # a INLOG falha: o dia continua na fila
    assert coletor.refazer_saida() == codigo


def test_rota_editada_com_o_indice_fora_do_ar_e_percebida_na_coleta_seguinte(area, sem_ariquemes, publicado, monkeypatch):
    coletor.usar_cidade("ariquemes")
    publicado["c/ariquemes/rotas.json"] = {"612": ["antiga"]}
    monkeypatch.setattr(coletor, "ASSIN_ROTA", {("ariquemes", "612", HOJE.isoformat()): "editada"})
    with pytest.raises(RuntimeError):
        coletor.conferir_rotas(HOJE.isoformat())
    publicado[pasta("ariquemes") + "index.json"] = sem_ariquemes
    coletor._FORA.clear()
    assert coletor.conferir_rotas(HOJE.isoformat()) == 1
    assert dias_locais(area, "ariquemes")[ha(9)]["rf"] == 1
    assert json.loads((area / "docs/c/ariquemes/rotas.json").read_text()) == {"612": ["editada", "antiga"]}


@pytest.mark.parametrize("status", [503, 429])
def test_rota_editada_com_as_rotas_fora_do_ar_e_percebida_na_coleta_seguinte(area, publicado, monkeypatch, status):
    coletor.usar_cidade("ariquemes")
    publicado[pasta("ariquemes") + "index.json"] = {"dias": {ONTEM: marca(), ha(9): marca()}}
    publicado["c/ariquemes/rotas.json"] = [Resposta(status, "agora não"), {"612": ["antiga"]}]
    monkeypatch.setattr(coletor, "ASSIN_ROTA", {("ariquemes", "612", HOJE.isoformat()): "editada"})
    assert coletor.conferir_rotas(HOJE.isoformat()) == 0
    assert not (area / "docs/c/ariquemes/rotas.json").exists()
    assert coletor.conferir_rotas(HOJE.isoformat()) == 1
    assert json.loads((area / "docs/c/ariquemes/rotas.json").read_text()) == {"612": ["editada", "antiga"]}


def test_cidade_sem_rotas_publicadas_comeca_a_lista(area, publicado, monkeypatch):
    coletor.usar_cidade("ariquemes")
    monkeypatch.setattr(coletor, "ASSIN_ROTA", {("ariquemes", "612", HOJE.isoformat()): "primeira"})
    assert coletor.conferir_rotas(HOJE.isoformat()) == 0
    assert json.loads((area / "docs/c/ariquemes/rotas.json").read_text()) == {"612": ["primeira"]}


# ------------------------------------------------ pedido de Ariquemes: a rota editada em 24/12 não pegou os dias que estavam fora do índice
PEDIDOS = os.path.join(os.path.dirname(__file__), "..", "coletor", "refazer_manual.json")


def test_dia_30_e_refeito_nas_12_cidades(area, publicado, monkeypatch):
    """30/12/2026 foi fechado com ruas que a INLOG não conta: refeito uma vez, sem mexer nos dias anteriores."""
    pedidos = [p for p in json.load(open(PEDIDOS, encoding="utf-8")) if p["id"].endswith("-2026-12-31")]
    assert sorted(p["cidade"] for p in pedidos) == sorted(coletor.CIDADES) and len({p["id"] for p in pedidos}) == 12
    assert {(p["de"], p["ate"]) for p in pedidos} == {("2026-12-30", "2026-12-30")}


def test_pedido_de_ariquemes_marca_os_16_dias_e_nao_repete_o_de_anapolis(area, publicado, monkeypatch, capsys):
    arq = area / "pedidos.json"
    arq.write_text(json.dumps([p for p in json.load(open(PEDIDOS, encoding="utf-8")) if not p["id"].endswith("-2026-12-31")]), encoding="utf-8")
    monkeypatch.setattr(coletor, "MANUAL_ARQ", str(arq))
    publicado[pasta("anapolis") + "index.json"]["manual"] = ["anapolis-2026-12-16"]
    publicado[pasta("ariquemes") + "index.json"]["dias"]["2026-12-13"] = {"s": "vazio", "v": 17.0}
    coletor.pedidos_manuais("2026-12-24")
    dias = dias_locais(area, "ariquemes")
    assert [d for d in sorted(dias) if dias[d].get("rf")] == ["2026-12-%02d" % n for n in range(6, 22)]
    assert not local(area, "anapolis").exists()
    assert "pedido para refazer dias (Ariquemes): 16 dias marcados · 0 falhas" in capsys.readouterr().out
    coletor.pedidos_manuais("2026-12-24")
    assert capsys.readouterr().out == ""


@pytest.mark.parametrize("sem_resposta, refeito", [(1, False), (0, True)], ids=["uma consulta sem resposta", "todas responderam"])
def test_dia_antigo_so_e_trocado_quando_a_inlog_respondeu_tudo(area, inlog, publicado, monkeypatch, sem_resposta, refeito):
    """Sem a resposta da rota de um setor, o dia viria sem o desenho dela no mapa."""
    for slug in coletor.CIDADES:
        publicado[pasta(slug) + "index.json"]["dias"] = {ONTEM: marca()}
    publicado[pasta("jatai") + "index.json"]["dias"][ha(90)] = marca(v=8, m=77)
    inlog.resposta = setores()
    monkeypatch.setattr(coletor, "conferir_tudo", lambda *a: 0)
    monta = coletor.montar

    def montar(*a, **k):
        coletor._CONS["f"] += sem_resposta
        return monta(*a, **k)
    monkeypatch.setattr(coletor, "montar", montar)
    coletor.main_refazer()
    d = dias_locais(area, "jatai")[ha(90)]
    assert (d["v"] != 8, d["m"] != 77) == (refeito, refeito)
    assert d.get("t", 0) == (0 if refeito else 1)


# ------------------------------------------------ dias de Ariquemes refeitos na hora de Brasília
class InlogDeAriquemes:
    """Um setor por dia, das 05h00 às 05h39 no relógio de lá. ruim(url): essa consulta estoura o tempo."""
    GAR = coletor.CIDADES["ariquemes"]["garagem"]

    def __init__(self, ruim=lambda u: False):
        self.ruim = ruim

    def get(self, u, **k):
        if self.ruim(u):
            raise coletor.requests.Timeout("sem resposta")
        la, lo = self.GAR
        if "CarregarGridPorData" in u:
            d = u.split("data=")[1]
            return Resposta(200, {"Data": {"Data": [{"MacroSetor": "ARIQUEMES - DOMICILIAR", "Setor": "1001 - TODOS", "Turno": "MANHA", "Situacao": "EXECUTADO", "Controle": 7, "CodigoSetor": 1,
                                                "Veiculo": "AQ-901", "PorcentagemRound": 60, "DisplayDataInicioAtividade": "%s/%s 05:00" % (d[8:10], d[5:7])}]}})
        if "CarregarRotaCompleta" in u:
            d = u.split("dt=")[1]
            return Resposta(200, [{"DataHoraInicio": d + "T05:00:00", "Veiculo": {"Identificador": "AQ-901"}, "CodigoVeiculo": 9, "SetoresColeta": [{"DataHoraInicio": d + "T05:10:00"}],
                              "RastreamentoHistorico": [{"DataHoraCompleta": d + "T05:%02d:00" % m, "Posicao": {"Latitude": la + .01 + m * 1e-3, "Longitude": lo}, "Velocidade": 7} for m in range(40)]}])
        if "CarregarRotasPlanejadas" in u:
            return Resposta(200, [{"Descricao": "Rota", "SetorRotaTrecho": [{"Codigo": 1, "Sequencia": 1, "SetorRotaTrechoPonto": [
                {"Sequencia": m, "Latitude": int((la + .01 + m * 1e-3) * 1e6), "Longitude": int(lo * 1e6)} for m in range(40)]}]}])
        return Resposta(200, {} if "CarregarDetalhes" in u else [])


@pytest.fixture
def ariquemes(area, publicado, monkeypatch):
    """12 dias fechados de Ariquemes na hora antiga. roda(inlog, fundo) faz uma execução da coleta ou do processo de fundo."""
    for slug in coletor.CIDADES:
        coletor.usar_cidade(slug)
        publicado[pasta(slug) + "index.json"] = {"dias": {ha(k): marca(v=17.0 if slug == "ariquemes" else coletor.versao(), pd=1) for k in range(1, 121)}}
    coletor.usar_cidade("ariquemes")
    for k in range(1, 121):
        coletor.criptografar(json.dumps({"dia": ha(k), "S": [{"s": "1001", "sit": "EXECUTADO", "pct": 60, "pgps": 98, "entrada": "05:10", "lin": [[1, [[0, 0], [1, 1]]]]}]}).encode(),
                             os.path.join(coletor.HIST, ha(k) + ".enc.json"), True, funcao="hist")
    for nome in ("pedidos_manuais", "regravar_bases", "recriptografar", "atualizar_pesos", "refazer_medias", "atualizar_conclusao", "conferir_regravacao", "alertas", "hoje_cidade",
                 "trazer_dias_antigos", "combinar_chaves"):
        monkeypatch.setattr(coletor, nome, lambda *a, **k: None)
    monkeypatch.setattr(coletor, "conferir_tudo", lambda *a: 0)
    monkeypatch.setattr(coletor, "frota_recente", lambda *a: set())
    monkeypatch.setattr(coletor, "FUNDO", [False])
    monkeypatch.setattr(coletor, "PARALELO", [8])

    def roda(inlog, fundo=False):
        monkeypatch.setattr(coletor, "_T0", coletor.time.time())
        monkeypatch.setattr(coletor, "_RESP", {})
        monkeypatch.setattr(coletor, "entrar", lambda: inlog)
        coletor.FUNDO[0] = False
        (coletor.main_refazer if fundo else coletor.main)()
        coletor.usar_cidade("ariquemes")
        return dias_locais(area, "ariquemes")

    def dia(k):
        coletor.usar_cidade("ariquemes")
        return coletor.abrir_dia(ha(k))["S"][0]
    roda.dia = dia
    return roda


def test_dias_recentes_de_ariquemes_passam_para_brasilia(ariquemes):
    ariquemes(InlogDeAriquemes())
    dias = ariquemes(InlogDeAriquemes())
    assert [dias[ha(k)]["v"] for k in range(1, 9)] == [coletor.versao()] * 7 + [17.0]
    assert [ariquemes.dia(k)["entrada"] for k in (1, 7, 8)] == ["06:10", "06:10", "05:10"]


@pytest.mark.parametrize("consulta", ["CarregarRotasPlanejadas", "CarregarRotaCompleta"])
def test_dia_bom_nao_e_trocado_por_um_incompleto(ariquemes, consulta):
    """Uma consulta do dia sem resposta: o dia guardado fica como está, na versão antiga, e entra quando a INLOG volta."""
    ruim = InlogDeAriquemes(lambda u: consulta in u and ha(3) in u)
    for _ in range(4):
        dias = ariquemes(ruim)
        if "tg" in dias[ha(3)]:   # passa a meia hora de espera
            dias[ha(3)]["tg"] = 0
            coletor.gravar_json({"dias": dias}, os.path.join(coletor.HIST, "index.json"))
    o = ariquemes.dia(3)
    assert dias[ha(3)]["v"] == 17.0 and dias[ha(3)]["tf"] and o["entrada"] == "05:10" and o["lin"] and o["pgps"] == 98
    assert ariquemes(InlogDeAriquemes())[ha(3)]["v"] == 17.0   # antes das 6 horas não insiste
    dias[ha(3)]["tf"] -= 7 * 3600
    coletor.gravar_json({"dias": dias}, os.path.join(coletor.HIST, "index.json"))
    for _ in range(3):
        dias = ariquemes(InlogDeAriquemes())
    assert dias[ha(3)]["v"] == coletor.versao() and ariquemes.dia(3)["entrada"] == "06:10"


def test_dia_bom_nao_perde_os_apontamentos_nem_o_peso(ariquemes, monkeypatch):
    """Só os apontamentos sem resposta: o dia fechado não é trocado por um sem eles, na coleta nem no processo de fundo."""
    class ComRealizado(InlogDeAriquemes):
        def get(self, u, **k):
            r = super().get(u, **k)
            if "CarregarGridPorData" in u:
                r.corpo["Data"]["Data"][0].update(CodigoSetorRealizado=5, Peso=700)
            return r
    ruim = ComRealizado(lambda u: "CarregarAtividadesSetor" in u)
    assert ariquemes(ruim)[ha(1)]["v"] == 17.0 and ariquemes(ruim, True)[ha(20)]["v"] == 17.0
    assert ariquemes.dia(20)["entrada"] == "05:10"


def test_dia_na_hora_antiga_nao_recebe_so_os_apontamentos(monkeypatch):
    """Eles viriam na hora de Brasília, com o resto do dia na de Rondônia: o dia espera ser refeito inteiro."""
    idx = {"dias": {ha(20): marca(v=17.0, ap=0)}}
    coletor.usar_cidade("ariquemes")
    assert coletor.dias_complemento(idx, HOJE.isoformat()) == []
    coletor.usar_cidade("jatai")
    assert coletor.dias_complemento(idx, HOJE.isoformat()) == [ha(20)]


@pytest.mark.parametrize("fora, sem_resposta, fecha", [(1, 1, False), (1, 0, True), (0, 1, True)])
def test_ontem_nao_fecha_sem_o_setor_fora_da_programacao_quando_falta_resposta(area, inlog, publicado, monkeypatch, fora, sem_resposta, fecha):
    """O caminhão sem macro só é achado pelo rastreador: sem a resposta dele, o setor sumiria do dia para sempre."""
    for slug in coletor.CIDADES:
        publicado[pasta(slug) + "index.json"]["dias"][ONTEM] = em_aberto(**({"nf": fora} if fora else {}))
    monta = coletor.montar

    def montar(*a, **k):
        coletor._CONS["f"] += sem_resposta
        return monta(*a, **k)
    monkeypatch.setattr(coletor, "montar", montar)
    inlog.resposta = setores()
    coletor.main()
    assert (dias_locais(area, "jatai")[ONTEM]["s"] == "final") == fecha
