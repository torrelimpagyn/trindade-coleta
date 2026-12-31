"""Ariquemes em hora de Brasília: a INLOG dá as horas da cidade no relógio de Rondônia (1 h a menos).
Uso: python -m pytest -q tests/test_fuso.py"""
import copy
import datetime as dt
import json
import os
import sys
import time

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "coletor"))
import coletor  # noqa: E402

DIA = "2026-12-28"
ROTA, HISTV = coletor.ROTA.format(c=1, d=DIA), coletor.HISTV.format(v=9, a="x", b="y")
ATIV, GRADE = coletor.ATIV.format(c=5), coletor.GRID.format(d=DIA)
PASSAGENS = coletor.PASSAGENS.format(la=-9.9, lo=-63.0, r=2000, d=DIA, d2="2026-12-29")

CONTROLE = {"DataHoraInicio": "2026-12-28T05:02:57", "DataHoraFim": "2026-12-28T11:44:43", "DataHoraFinalizacao": "2026-12-28T12:57:17.698",
            "DataHoraInsercao": "2026-12-28T06:04:42.726", "Veiculo": {"Identificador": "AQ-901"}, "CodigoVeiculo": 9,
            "SetoresColeta": [{"DataHoraInicio": "2026-12-28T05:20:00", "DataHoraFim": None}],
            "PontosParada": [{"DataHoraInicio": "2026-12-28T06:00:00", "DataHoraFim": "2026-12-28T06:10:00"}],
            "RastreamentoHistorico": [{"DataHoraCompleta": "2026-12-28T05:03:07", "Posicao": {"Latitude": -9.92, "Longitude": -63.02}},
                                      {"DataHoraCompleta": "2026-12-28T23:30:00", "Posicao": {"Latitude": -9.92, "Longitude": -63.02}}]}


class Inlog:
    """Responde cada endereço com uma cópia nova, como a rede, e conta os pedidos."""

    def __init__(self, respostas):
        self.respostas, self.pedidos = respostas, 0

    def get(self, url, **k):
        self.pedidos += 1
        j = copy.deepcopy(self.respostas[url])

        class R:
            status_code, text = 200, ""

            @staticmethod
            def json():
                return j
        return R


@pytest.fixture(autouse=True)
def limpo(monkeypatch, tmp_path):
    monkeypatch.setattr(coletor, "_RESP", {})
    monkeypatch.setattr(coletor, "CACHE", str(tmp_path / "cache"))
    os.makedirs(coletor.CACHE)


def cidade(monkeypatch, slug):
    monkeypatch.setattr(coletor, "CID", dict(coletor.CIDADES[slug], slug=slug))


def test_horas_da_rota_de_ariquemes_ficam_em_brasilia(monkeypatch):
    cidade(monkeypatch, "ariquemes")
    c = coletor.pegar_lista(Inlog({ROTA: [CONTROLE]}), ROTA)[0]
    assert (c["DataHoraInicio"], c["DataHoraFim"]) == ("2026-12-28T06:02:57", "2026-12-28T12:44:43")
    assert c["SetoresColeta"][0] == {"DataHoraInicio": "2026-12-28T06:20:00", "DataHoraFim": None}
    assert c["PontosParada"][0] == {"DataHoraInicio": "2026-12-28T07:00:00", "DataHoraFim": "2026-12-28T07:10:00"}
    assert [h["DataHoraCompleta"] for h in c["RastreamentoHistorico"]] == ["2026-12-28T06:03:07", "2026-12-29T00:30:00"]


def test_hora_do_servidor_da_inlog_ja_e_a_de_brasilia(monkeypatch):
    cidade(monkeypatch, "ariquemes")
    c = coletor.pegar_lista(Inlog({ROTA: [CONTROLE]}), ROTA)[0]
    assert (c["DataHoraFinalizacao"], c["DataHoraInsercao"]) == ("2026-12-28T12:57:17.698", "2026-12-28T06:04:42.726")


def test_a_hora_e_corrigida_uma_vez_so(monkeypatch):
    """Resposta baixada em paralelo e guardada, e a mesma resposta pedida de novo."""
    cidade(monkeypatch, "ariquemes")
    s = Inlog({ROTA: [CONTROLE]})
    coletor.buscar_varios(s, [ROTA])
    for _ in range(3):
        assert coletor.pegar_lista(s, ROTA)[0]["DataHoraInicio"] == "2026-12-28T06:02:57"
    coletor.buscar_varios(s, [ROTA])
    assert coletor._RESP[ROTA][0]["DataHoraInicio"] == "2026-12-28T06:02:57" and s.pedidos == 1


def test_passagens_historico_e_apontamentos(monkeypatch):
    cidade(monkeypatch, "ariquemes")
    s = Inlog({PASSAGENS: [{"Historico": [{"DataHora": "2026-12-28T14:40:58", "DataHoraGMT": "2026-12-28T18:40:58"}]}],
               HISTV: [{"DataHora": "2026-12-28T13:42:47", "DataHoraGMT": "2026-12-28T17:42:47"}],
               ATIV: [{"DataHora": "2026-12-28T05:28:35"}]})
    assert coletor.pegar_lista(s, PASSAGENS)[0]["Historico"][0] == {"DataHora": "2026-12-28T15:40:58", "DataHoraGMT": "2026-12-28T18:40:58"}
    assert coletor.pegar_json(s, HISTV)[0] == {"DataHora": "2026-12-28T14:42:47", "DataHoraGMT": "2026-12-28T17:42:47"}
    assert coletor.pegar_json(s, ATIV)[0]["DataHora"] == "2026-12-28T06:28:35"


@pytest.mark.parametrize("slug", [x for x in coletor.CIDADES if x != "ariquemes"])
def test_as_outras_cidades_nao_mudam(monkeypatch, slug):
    cidade(monkeypatch, slug)
    s = Inlog({HISTV: [{"DataHora": "2026-12-28T13:42:47"}], ROTA: [CONTROLE]})
    assert coletor.pegar_json(s, HISTV) == [{"DataHora": "2026-12-28T13:42:47"}] and coletor.pegar_json(s, ROTA) == [CONTROLE]
    x = {"DisplayDataInicioAtividade": "28/12 05:02", "DisplayUltimoPeriodico": "28/12 14:45"}
    assert coletor.grade_em_brasilia(x) == x


def test_a_grade_e_de_todas_as_cidades_e_fica_como_veio(monkeypatch):
    """A mesma resposta serve para as 12: só a linha usada na conta de Ariquemes é corrigida, numa cópia."""
    cidade(monkeypatch, "ariquemes")
    x = {"DisplayDataInicioAtividade": "27/12 23:30", "DisplayUltimoPeriodico": "28/12 14:45", "Setor": "1001"}
    g = {"Data": {"Data": [x]}}
    veio = coletor.pegar_json(Inlog({GRADE: g}), GRADE)
    assert veio == g
    y = coletor.grade_em_brasilia(veio["Data"]["Data"][0])
    assert y == {"DisplayDataInicioAtividade": "28/12 00:30", "DisplayUltimoPeriodico": "28/12 15:45", "Setor": "1001"} and veio == g


@pytest.mark.parametrize("v", [None, "", "—", "ontem", "0001-01-01T00:00:00", 5])
def test_hora_vazia_ou_estranha_fica_como_esta(monkeypatch, v):
    cidade(monkeypatch, "ariquemes")
    assert coletor.pegar_json(Inlog({HISTV: [{"DataHora": v}]}), HISTV) == [{"DataHora": v}]
    x = {"DisplayDataInicioAtividade": v, "DisplayUltimoPeriodico": v}
    assert coletor.grade_em_brasilia(x) == x


def test_resposta_que_nao_e_lista_nao_derruba(monkeypatch):
    cidade(monkeypatch, "ariquemes")
    for j in (None, {}, {"Erro": 1}, [None, 3, {}], [{"RastreamentoHistorico": None, "SetoresColeta": [None], "PontosParada": {}}]):
        assert coletor.pegar_json(Inlog({ROTA: j}), ROTA) == j


def test_guardado_na_hora_antiga_nao_se_mistura(monkeypatch):
    """O que a execução em andamento guardou em hora de Rondônia não é lido como se fosse de Brasília."""
    lin = [{"Setor": "1001 - SEG", "CodigoSetorRealizado": 5, "Situacao": "EXECUTADO", "Peso": 700, "Veiculo": "AQ-901"}]
    hoje = dt.date.today().isoformat()
    velho = {"5": {"fs": hoje + "T09:00", "cg": hoje + "T10:00"}}
    for arq, d in (("apontamentos.json", velho), ("pesagens.json", {"5|700": [["09:30", 700]]})):
        with open(os.path.join(coletor.CACHE, arq), "w") as f:
            json.dump(d, f)
    resposta = [{"DescricaoFormatada": "FIM SETOR", "DataHora": hoje + "T09:00:00"}, {"DescricaoFormatada": "CHEG GARAGEM", "DataHora": hoje + "T10:00:00"},
                {"Descricao": "PESO", "ValorString": "700", "DataHora": hoje + "T09:30:00"}]
    cidade(monkeypatch, "ariquemes")
    s = Inlog({ATIV: resposta})
    assert coletor.apontamentos(s, lin, False) == {"1001": {"fs": "10:00", "cg": "11:00"}}
    assert coletor.pesagens(s, lin) == {"1001": [["10:30", 700, "AQ-901"]]}
    cidade(monkeypatch, "anapolis")   # nas outras, o que já foi consultado continua valendo
    s = Inlog({})
    assert coletor.apontamentos(s, lin, False) == {"1001": {"fs": "09:00", "cg": "10:00"}}
    assert coletor.pesagens(s, lin) == {"1001": [["09:30", 700, "AQ-901"]]} and s.pedidos == 0


def quadro(monkeypatch, slug, gpsx=None):
    """montar() do dia em andamento, às 15h42 de Brasília, com um setor ativo: a última posição é das 14h41 no relógio da cidade."""
    cidade(monkeypatch, slug)
    monkeypatch.setattr(coletor, "C", 1.0)
    la, lo = coletor.CID["garagem"]
    pontos = [{"DataHoraCompleta": "2026-12-28T%02d:%02d:00" % (12 + m // 60, m % 60), "Posicao": {"Latitude": la + .01 + m * 1e-4, "Longitude": lo}, "Velocidade": 12}
              for m in range(162)]
    linha = {"MacroSetor": coletor.CID["chave"] + " - DOMICILIAR", "Setor": "2001 - SEG/QUI - TARDE", "Turno": "TARDE", "Situacao": "ATIVO", "Controle": 77, "CodigoSetor": 1,
             "Veiculo": "AQ-901", "PorcentagemRound": 49, "DisplayDataInicioAtividade": "28/12 12:00", "DisplayUltimoPeriodico": "28/12 14:41"}
    ctrl = {"DataHoraInicio": "2026-12-28T12:00:07", "Veiculo": {"Identificador": "AQ-901"}, "CodigoVeiculo": 9, "SetoresColeta": [{"DataHoraInicio": "2026-12-28T12:05:00"}],
            "RastreamentoHistorico": pontos}

    class S:
        pedidos = []

        def get(self, url, **k):
            S.pedidos.append(url)
            j = {"Data": {"Data": [dict(linha)] if DIA in url else []}} if "CarregarGridPorData" in url else [copy.deepcopy(ctrl)] if "CarregarRotaCompleta" in url else []
            return type("R", (), {"status_code": 200, "text": "", "json": staticmethod(lambda: j)})
    monkeypatch.setattr(coletor, "frota_recente", lambda *a: set())
    monkeypatch.setattr(coletor, "aneis_cidade", lambda *a: {})
    monkeypatch.setattr(coletor, "GPSX", gpsx if gpsx is not None else {})
    d, gps = coletor.montar(S(), DIA, {"garagem": coletor.CID["garagem"], "aterro": None, "setores": None}, "15:42")
    return d["S"][0], gps, S.pedidos


def test_rota_em_andamento_de_ariquemes_nao_parece_parada(monkeypatch):
    o, gps, _ = quadro(monkeypatch, "ariquemes")
    assert o["ult"] == "28/12 15:41" and o["ugps"] == "15:41" and o["vivo"][0][3] == "15:41"
    assert o["entrada"] == "13:05" and o["gps"][0][1:3] == ["13:00", "15:41"]
    assert max(t for t, *_ in gps) == dt.datetime(2026, 12, 28, 15, 41)


def test_a_mesma_rota_em_outra_cidade_fica_como_a_inlog_mostra(monkeypatch):
    o, _, _ = quadro(monkeypatch, "araguari")
    assert o["ult"] == "28/12 14:41" and o["ugps"] == "14:41" and o["entrada"] == "12:05"


def test_historico_do_caminhao_pedido_na_hora_certa(monkeypatch):
    """A janela da consulta (em GMT) sai das horas corrigidas: 13h00 de Brasília menos 5 h são 11h00 em GMT."""
    _, _, pedidos = quadro(monkeypatch, "ariquemes")
    assert any("CarregarHistoricoVeiculoPorData" in u and "dataHoraInicio=2026-12-28%2011:00:00" in u for u in pedidos)


def test_garagem_guardada_na_hora_antiga_e_consultada_de_novo(monkeypatch):
    velho = {"ariquemes|%s|gar|9" % DIA: {"t": time.time(), "a": "2026-12-28T00:00:00", "b": "2026-12-29T23", "per": []}}
    _, _, pedidos = quadro(monkeypatch, "ariquemes", velho)
    assert any("CarregarHistoricoVeiculoPorData" in u for u in pedidos)


def test_so_o_historico_de_ariquemes_e_refeito(monkeypatch):
    """Os dias já guardados estão na hora de Rondônia: os 7 últimos a coleta refaz, os outros ficam com o processo de fundo."""
    ha = lambda k: (dt.date.fromisoformat(DIA) - dt.timedelta(days=k)).isoformat()
    for slug in coletor.CIDADES:
        cidade(monkeypatch, slug)
        v = 17.0 + (coletor.REV_CIDADE.get(slug, 0) / 100 if slug != "ariquemes" else 0)
        idx = {"dias": {ha(k): {"s": "final", "v": v, "ap": 2, "cf": coletor.CF_V} for k in range(1, 121)}}
        fundo = coletor.dias_refazer(idx, DIA)
        if slug != "ariquemes":
            assert coletor.proximo_dia_antigo(idx, DIA, 0) is None and fundo == []
            continue
        coleta = []
        while (d := coletor.proximo_dia_antigo(idx, DIA, 0)):
            coleta.append(d)
            idx["dias"][d]["v"] = coletor.versao()
        assert coleta == [ha(k) for k in range(1, 8)] and sorted(fundo) == sorted(ha(k) for k in range(8, 121))


# ------------------------------------------------ o que já estava guardado na hora de Rondônia
def test_consulta_recente_dos_apontamentos_nao_segura_a_primeira_leitura(monkeypatch):
    lin = [{"Setor": "1001 - SEG", "CodigoSetorRealizado": 5, "Situacao": "EXECUTADO"}]
    hoje = dt.date.today().isoformat()
    with open(os.path.join(coletor.CACHE, "apontamentos_falhas.json"), "w") as f:
        json.dump({"5": time.time()}, f)
    cidade(monkeypatch, "ariquemes")
    s = Inlog({ATIV: [{"DescricaoFormatada": "SAIDA GARAGEM", "DataHora": hoje + "T05:00:00"}]})
    assert coletor.apontamentos(s, lin, False) == {"1001": {"sg": "06:00"}}


def test_hora_de_sempre_soma_1h_so_nos_dias_ainda_nao_refeitos(monkeypatch):
    seg = [(dt.date.fromisoformat(DIA) - dt.timedelta(days=7 * k)).isoformat() for k in range(1, 9)]
    velhos = {d: {"1001": ["23:30", 100]} for d in seg[4:]}
    C = {"d": {**{d: {"1001": ["00:30", 100]} for d in seg[:4]}, **velhos}, "dv": {**{d: "17.01|5" for d in seg[:4]}, seg[4]: "17.0|5", seg[5]: "8|0", seg[6]: 0}}
    cidade(monkeypatch, "ariquemes")
    assert coletor.media_conclusao(C, DIA) == {"1001": ["00:30", 8, "c"]}
    cidade(monkeypatch, "jatai")
    assert coletor.media_conclusao({"d": velhos, "dv": {d: "17.0|5" for d in velhos}}, DIA) == {"1001": ["23:30", 4, "c"]}


@pytest.mark.parametrize("slug,soma", [("ariquemes", 60), ("jatai", 0)])
def test_datas_das_ruas_guardadas_somam_1h_uma_vez_so(monkeypatch, tmp_path, slug, soma):
    cidade(monkeypatch, slug)
    monkeypatch.setattr(coletor, "senhas_abrir", lambda *a, **k: ["x"])
    monkeypatch.setattr(coletor, "decifrar", lambda e, s: (json.dumps(e), 0))
    monkeypatch.setattr(coletor, "arq_ruas", lambda: str(tmp_path / "ruas.json"))
    monkeypatch.setattr(coletor, "SAIDA", str(tmp_path / "painel.json"))
    monkeypatch.setattr(coletor, "arq_consulta", lambda: str(tmp_path / "consulta.json"))
    monkeypatch.setattr(coletor, "criptografar", lambda b, arq, *a, **k: open(arq, "wb").write(b))
    nomes = ["Rua A|", "Rua B|", "Rua C|"]
    (tmp_path / "consulta.json").write_text(json.dumps({"streets": [["Rua A", "", [], ""], ["Rua B", "", [], ""], ["Rua C", "", [], ""]], "ult0": [500, 0, 0]}))
    (tmp_path / "ruas.json").write_text(json.dumps({"ruas": {"Rua A|": 1000}}))
    (tmp_path / "painel.json").write_text(json.dumps({"ruas": [900, 2000, 0], "lista": coletor.versao_ruas(nomes)}))
    for _ in range(3):
        assert coletor.historico_ruas(None, DIA, [])[0] == [1000 + soma, 2000 + soma, 0]
        (tmp_path / "painel.json").unlink(missing_ok=True)
        (tmp_path / "painel.json").write_text(json.dumps(dict({"ruas": [1000 + soma, 2000 + soma, 0], "lista": coletor.versao_ruas(nomes)}, **({"hb": 1} if soma else {}))))
    assert ("hb" in json.loads((tmp_path / "ruas.json").read_text())) == bool(soma)


def test_dia_que_nao_foi_refeito_volta_para_a_fila_depois_de_6_horas(monkeypatch):
    cidade(monkeypatch, "ariquemes")
    d3, d20 = ((dt.date.fromisoformat(DIA) - dt.timedelta(days=k)).isoformat() for k in (3, 20))
    v = {"s": "final", "v": 17.0, "ap": 2, "n": 1, "cf": coletor.CF_V}
    dias = {(dt.date.fromisoformat(DIA) - dt.timedelta(days=k)).isoformat(): {"s": "final", "v": coletor.versao(), "ap": 2, "cf": coletor.CF_V} for k in range(1, 61)}
    dias.update({d3: dict(v), d20: dict(v)})
    for d in (d3, d20):
        coletor.desistir(dias[d])
        assert dias[d]["v"] == 17.0
    assert coletor.proximo_dia_antigo({"dias": dias}, DIA, 0) is None and coletor.dias_refazer({"dias": dias}, DIA) == []
    for d in (d3, d20):
        dias[d]["tf"] -= 7 * 3600
    assert coletor.proximo_dia_antigo({"dias": dias}, DIA, 0) == d3 and coletor.dias_refazer({"dias": dias}, DIA) == [d20]
    cidade(monkeypatch, "jatai")   # nas outras, desistir continua levando a versão atual
    x = dict(v, v=16)
    coletor.desistir(x)
    assert x["v"] == coletor.versao() and "tf" not in x
