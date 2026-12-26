"""A data da última coleta de cada rua não se perde: nem na troca da senha, nem quando o publicado não abre."""
import datetime as dt
import json
import os
import shutil

import pytest
from test_historico import Resposta, area, coletor, esperas  # noqa: F401

CADASTRO = os.path.join(os.path.dirname(__file__), "..", "coletor", "setores_trindade.json")
DIA, AGORA = "2026-12-24", dt.datetime(2026, 12, 24, 9, 0, tzinfo=coletor.TZ)
SLUG = "jatai"
LAT, LON = -17.88, -51.72


def m(dia, hora=8):
    return coletor.minutos(dt.datetime(2026, 12, dia, hora))


# rua 0: o caminhão passa hoje; rua 1: última coleta em 15/12; rua 2: nunca
CONSULTA, ANTES, DEPOIS = [m(1), m(1), 0], [m(10), m(15), 0], [m(23), m(1), 0]
HOJE_NA_RUA_0 = [(dt.datetime(2026, 12, 24, 8, 30), LAT, LON, 10)]


class Raw:
    """O que o GitHub entrega: {"<ramo ou commit>/<caminho>": conteúdo ou falha}. O que não está é 404."""

    def __init__(self):
        self.arqs, self.pedidos = {}, []

    def get(self, url, timeout=None, **k):
        p = url.split("/trindade-coleta/", 1)[1].split("?")[0]
        self.pedidos.append(p)
        v = self.arqs.get(p)
        if isinstance(v, list):   # uma resposta por vez; a última fica valendo
            v = v.pop(0) if len(v) > 1 else v[0]
        if isinstance(v, Exception):
            raise v
        if isinstance(v, Resposta):
            return v
        return Resposta(404, "404: Not Found") if v is None else Resposta(200, v)


def raiz(slug):
    return coletor.CIDADES[slug].get("raiz", "c/%s/" % slug)


def fechado(area, slug, conteudo, senha="nova"):
    """O conteúdo criptografado com a senha da cidade que sai da senha do site indicada."""
    arq = area / "fechado.json"
    coletor.criptografar(json.dumps(conteudo).encode(), str(arq), senha=coletor.senha_cidade(slug, senha), it=coletor.ITER_CIDADE)
    return json.loads(arq.read_text())


def aberto(arq):
    return json.loads(coletor.decifrar(json.loads(arq.read_text()), coletor.senhas_abrir())[0])


def consulta(area, slug, ruas=(0, 1, 2), ult0=CONSULTA):
    """A lista de ruas da consulta de endereços, na ordem dada. A rua 0 é a que o caminhão percorre hoje."""
    arq = area / "docs" / raiz(slug) / "consulta_dados.json"
    arq.parent.mkdir(parents=True, exist_ok=True)
    geo = [coletor.enc([(LAT + k / 100, LON), (LAT + k / 100, LON + .0005)]) for k in ruas]
    arq.write_text(json.dumps({"streets": [["Rua %d" % k, "Centro", [], g] for k, g in zip(ruas, geo)], "ult0": ult0}))


def por_nome(datas, ruas=(0, 1, 2)):
    return {"Rua %d|Centro" % k: v for k, v in zip(ruas, datas) if v}


def base(area, slug=SLUG):
    return area / "docs" / "c" / slug / "ruas.enc.json"


def rodada(area, slug=SLUG, dia=DIA):
    """Uma coleta da cidade; devolve as datas que vão para o site."""
    coletor.usar_cidade(slug)
    coletor.hoje_cidade(None, dia, AGORA)
    return aberto(area / "docs" / raiz(slug) / "dados.enc.json").get("ruas")


def outra_execucao(area, raw):
    """O que está em docs/ é publicado (como em publicar(): o que não está no disco continua como estava) e a máquina é outra."""
    docs = area / "docs"
    for p in docs.rglob("*.json"):
        rel = p.relative_to(docs).as_posix()
        if p.name != "consulta_dados.json" and (rel == "dados.enc.json" or rel.split("/")[0] in ("hist", "c")):
            raw.arqs["dados/" + rel] = json.loads(p.read_text())
            p.unlink()
    shutil.rmtree(coletor.CACHE, ignore_errors=True)


@pytest.fixture
def raw(area, esperas, monkeypatch):
    """23/12, 20h10: datas certas, senha antiga. Depois da troca, o site ficou com as datas da consulta de endereços."""
    monkeypatch.setenv("SENHA_SITE", "nova")
    monkeypatch.setenv("SENHA_SITE_ANTIGA", "antiga")
    r = Raw()
    monkeypatch.setattr(coletor.requests, "get", r.get)
    monkeypatch.setattr(coletor, "montar", lambda s, d, cad, at: ({"dia": d, "at": at, "S": [{"s": "1001", "sit": "ATIVO", "pct": 40}]}, HOJE_NA_RUA_0))
    shutil.copy(CADASTRO, area / "coletor")
    for slug in (SLUG, "trindade"):
        consulta(area, slug)
        r.arqs["dados/" + raiz(slug) + "hist/index.json"] = {"dias": {}}
        r.arqs["dados/" + raiz(slug) + "dados.enc.json"] = fechado(area, slug, {"ruas": DEPOIS})
        r.arqs[coletor.RUAS_DE + "/" + raiz(slug) + "dados.enc.json"] = fechado(area, slug, {"ruas": ANTES}, "antiga")
    return r


@pytest.fixture
def com_base(area, raw):
    """A base das datas já existe no ramo dados (o conserto já rodou)."""
    raw.arqs["dados/c/jatai/ruas.enc.json"] = fechado(area, SLUG, {"ruas": por_nome(ANTES)})
    return raw


CERTAS = [m(24, 8) + 30, m(15), 0]


# ------------------------------------------------ as datas de antes da troca da senha voltam
@pytest.mark.parametrize("slug", [SLUG, "trindade"])
def test_as_datas_de_antes_da_troca_voltam_e_a_mais_nova_vale(area, raw, slug, capsys):
    assert rodada(area, slug) == CERTAS
    assert aberto(base(area, slug))["ruas"] == por_nome(CERTAS)
    assert "datas das ruas de volta (%s): 1 ruas, 0 falhas" % coletor.CIDADES[slug]["nome"] in capsys.readouterr().out


def test_as_datas_voltam_uma_vez_so(area, raw):
    rodada(area)
    raw.pedidos.clear()
    assert rodada(area) == CERTAS
    outra_execucao(area, raw)
    assert rodada(area) == CERTAS
    assert not [p for p in raw.pedidos if p.startswith(coletor.RUAS_DE)]


@pytest.mark.parametrize("falha", [Resposta(503, "fora do ar"), Resposta(404, "404: Not Found"), coletor.requests.ConnectionError("rede")])
def test_se_a_publicacao_antiga_nao_abre_o_site_segue_e_a_coleta_seguinte_tenta_de_novo(area, raw, falha):
    antiga = coletor.RUAS_DE + "/c/jatai/dados.enc.json"
    certo, raw.arqs[antiga] = raw.arqs[antiga], falha
    assert rodada(area) == [CERTAS[0], m(1), 0]
    assert not base(area).exists()
    raw.arqs[antiga] = certo
    assert rodada(area) == CERTAS and base(area).exists()


def test_depois_do_prazo_a_base_nasce_das_datas_de_agora(area, raw):
    assert rodada(area, dia="2026-12-27") == [CERTAS[0], m(1), 0]
    assert aberto(base(area))["ruas"] == por_nome([CERTAS[0], m(1), 0])
    assert not [p for p in raw.pedidos if p.startswith(coletor.RUAS_DE)]


def test_rua_coletada_depois_da_troca_fica_com_a_data_do_painel(area, raw, monkeypatch):
    """O caminhão passou entre as 20h10 de 23/12 e agora, e hoje não: vale a data do painel, mais nova que a recuperada."""
    monkeypatch.setattr(coletor, "montar", lambda s, d, cad, at: ({"dia": d, "at": at, "S": [{"s": "1001", "sit": "ATIVO", "pct": 40}]}, []))
    assert rodada(area) == [m(23), m(15), 0]


def test_o_log_diz_quando_as_datas_de_antes_nao_voltaram(area, raw, capsys):
    del raw.arqs[coletor.RUAS_DE + "/c/jatai/dados.enc.json"]
    rodada(area)
    assert "datas das ruas de antes da troca: falhou (Jataí)" in capsys.readouterr().out


# ------------------------------------------------ daqui para a frente não se perdem mais
@pytest.mark.parametrize("falha", [Resposta(503, "fora do ar"), Resposta(404, "404: Not Found"), Resposta(200, "<html>")])
def test_dados_publicados_que_nao_abrem_nao_zeram_as_datas(area, com_base, falha):
    com_base.arqs["dados/c/jatai/dados.enc.json"] = falha
    assert rodada(area) == CERTAS


def test_com_tudo_fora_do_ar_a_base_publicada_nao_e_trocada(area, com_base):
    guardada = com_base.arqs["dados/c/jatai/ruas.enc.json"]
    com_base.arqs["dados/c/jatai/ruas.enc.json"] = com_base.arqs["dados/c/jatai/dados.enc.json"] = Resposta(503, "fora do ar")
    assert rodada(area) == [CERTAS[0], m(1), 0]      # o painel sai, com as datas que há
    assert not base(area).exists()
    com_base.arqs["dados/c/jatai/ruas.enc.json"] = guardada
    assert rodada(area) == CERTAS                    # e na coleta seguinte elas voltam


def test_secrets_errados_na_troca_da_senha_nao_param_o_painel_nem_perdem_datas(area, com_base, monkeypatch, capsys):
    monkeypatch.setenv("SENHA_SITE", "mais nova")
    monkeypatch.setenv("SENHA_SITE_ANTIGA", "mais nova")   # como em 23/12: os dois iguais
    assert rodada(area) == [CERTAS[0], m(1), 0]
    assert "falhou" in capsys.readouterr().out
    outra_execucao(area, com_base)
    assert rodada(area)[1] == m(1)
    outra_execucao(area, com_base)
    monkeypatch.setenv("SENHA_SITE_ANTIGA", "nova")        # secret corrigido
    assert rodada(area) == CERTAS
    outra_execucao(area, com_base)
    monkeypatch.delenv("SENHA_SITE_ANTIGA")                # e depois apagado
    assert rodada(area) == CERTAS


def test_o_log_publico_so_leva_o_tipo_do_erro(area, com_base, capsys):
    com_base.arqs["dados/c/jatai/ruas.enc.json"] = com_base.arqs["dados/c/jatai/dados.enc.json"] = coletor.requests.ConnectionError("https://interno/detalhe")
    rodada(area)
    saida = capsys.readouterr().out
    assert "datas das ruas: falhou (ConnectionError)" in saida and "interno" not in saida


def test_leitura_das_ruas_tem_tempo_limite(area, raw, monkeypatch):
    """Sem ele, uma conexão que não responde prenderia as 12 cidades."""
    limites = {}
    monkeypatch.setattr(coletor.requests, "get", lambda url, timeout=None, **k: limites.update({url.split("?")[0]: timeout}) or raw.get(url))
    rodada(area)
    assert len([u for u in limites if u.endswith(("ruas.enc.json", "dados.enc.json"))]) == 3 and all(limites.values())


def test_da_segunda_coleta_em_diante_nao_depende_da_rede(area, com_base):
    rodada(area)
    com_base.arqs.clear()
    com_base.pedidos.clear()
    assert rodada(area) == CERTAS
    assert not [p for p in com_base.pedidos if "ruas" in p or p.endswith("dados.enc.json")]


def test_coleta_sem_a_lista_de_ruas_nao_apaga_as_datas(area, com_base, monkeypatch):
    certo = coletor.indice_ruas
    monkeypatch.setattr(coletor, "indice_ruas", lambda *a: 1 / 0)
    assert rodada(area) is None                      # a consulta de ruas falhou nesta coleta; o painel saiu
    monkeypatch.setattr(coletor, "indice_ruas", certo)
    assert rodada(area) == CERTAS


def test_um_404_passageiro_da_base_nao_faz_a_cidade_recomecar(area, com_base):
    """Logo depois de cada publicação o GitHub pode responder 404 por instantes."""
    p = "dados/c/jatai/ruas.enc.json"
    com_base.arqs[p] = [Resposta(404, "404: Not Found"), com_base.arqs[p]]
    com_base.arqs["dados/c/jatai/dados.enc.json"] = Resposta(503, "fora do ar")
    assert rodada(area, dia="2026-12-27") == CERTAS
    assert aberto(base(area))["ruas"] == por_nome(CERTAS)


# ------------------------------------------------ a lista de ruas é refeita (todo dia 1º): cada data segue a sua rua
@pytest.mark.parametrize("ruas", [(2, 1, 0), (0, 2, 1), (5, 0, 1, 2), (0, 1)])
@pytest.mark.parametrize("nova_execucao", [False, True])
def test_lista_refeita_nao_troca_nem_perde_datas(area, com_base, ruas, nova_execucao):
    assert rodada(area) == CERTAS
    if nova_execucao:
        outra_execucao(area, com_base)
    certa = dict(zip((0, 1, 2, 5), CERTAS + [0]))
    consulta(area, SLUG, ruas, [0] * len(ruas))
    assert rodada(area) == [certa[k] for k in ruas]
    assert rodada(area) == [certa[k] for k in ruas]
    assert aberto(base(area))["ruas"] == por_nome([certa[k] for k in ruas], ruas)


def test_rua_que_entra_na_lista_parte_da_data_da_consulta(area, com_base):
    rodada(area)
    consulta(area, SLUG, (4, 0, 1, 2), [m(20), m(1), m(1), 0])
    assert rodada(area) == [m(20)] + CERTAS


def test_lista_refeita_com_a_base_fora_do_ar_nao_usa_o_painel_da_lista_de_antes(area, com_base):
    rodada(area)
    outra_execucao(area, com_base)
    guardada, com_base.arqs["dados/c/jatai/ruas.enc.json"] = com_base.arqs["dados/c/jatai/ruas.enc.json"], Resposta(503, "fora do ar")
    consulta(area, SLUG, (2, 1, 0), [0, m(2), 0])
    assert rodada(area) == [0, m(2), CERTAS[0]]      # sem a base: só o que é certo, a consulta e o GPS de hoje
    com_base.arqs["dados/c/jatai/ruas.enc.json"] = guardada
    assert rodada(area) == [0, m(15), CERTAS[0]]


@pytest.mark.parametrize("slug, trocadas", [("luziania", True), (SLUG, False)])
def test_luziania_nao_recebe_a_data_da_rua_vizinha(area, raw, slug, trocadas):
    """02/12, 04h14: a lista de Luziânia foi refeita com o mesmo total e 1.549 ruas (posições 208 a 1756) em outro lugar."""
    n, na_troca = 1760, m(2, 4) + 29
    antes = [0] * n
    antes[207] = antes[208] = antes[209] = antes[1757] = m(1)
    antes[1756], antes[300] = na_troca, na_troca + 1
    ult0 = [0] * n
    ult0[209] = coletor.minutos(dt.datetime(2026, 11, 28, 9))
    consulta(area, slug, range(n), ult0)
    for p, senha, datas in (("dados/", "nova", ult0), (coletor.RUAS_DE + "/", "antiga", antes)):
        raw.arqs[p + raiz(slug) + "dados.enc.json"] = fechado(area, slug, {"ruas": datas}, senha)
    raw.arqs["dados/" + raiz(slug) + "hist/index.json"] = {"dias": {}}
    datas = rodada(area, slug)
    assert datas[0] == CERTAS[0] and datas[207] == datas[1757] == m(1) and datas[300] == na_troca + 1
    assert [datas[k] for k in (208, 209, 1756)] == ([0, ult0[209], 0] if trocadas else [m(1), m(1), na_troca])


# ------------------------------------------------ o que já valia continua valendo
def test_cidade_nova_parte_da_consulta_de_enderecos(area, raw):
    for p in [p for p in raw.arqs if p.endswith("dados.enc.json")]:
        del raw.arqs[p]
    assert rodada(area, dia="2026-12-27") == [CERTAS[0], m(1), 0]
    assert base(area).exists()


def test_trindade_sem_nenhuma_data_busca_os_ultimos_dias_na_inlog(area, raw, monkeypatch):
    for p in [p for p in raw.arqs if p.endswith("dados.enc.json")]:
        del raw.arqs[p]
    pedidos = []
    monkeypatch.setattr(coletor, "gps_do_dia", lambda s, d: pedidos.append(d) or [])
    rodada(area, "trindade", dia="2026-12-27")
    assert pedidos == ["2026-12-%d" % d for d in range(20, 27)]


def test_trindade_nao_para_quando_a_inlog_recusa_um_dos_7_dias(area, raw, monkeypatch):
    """23/12, 20h32: sem abrir nada do publicado, Trindade foi buscar os 7 dias na INLOG e parou inteira no que ela recusa."""
    for p in [p for p in raw.arqs if p.endswith("dados.enc.json")]:
        raw.arqs[p] = Resposta(503, "fora do ar")

    def gps(s, d):
        if d in ("2026-12-18", "2026-12-23"):
            coletor.falha("resposta inesperada da INLOG")
        return [(dt.datetime(2026, 12, int(d[8:]), 8), LAT + .01, LON, 10)]
    monkeypatch.setattr(coletor, "gps_do_dia", gps)
    assert rodada(area, "trindade") == [CERTAS[0], m(22), 0]
