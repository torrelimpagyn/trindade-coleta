"""Velocidade média da rota e pontos de GPS com posição impossível.
Uso: python -m pytest -q tests/test_velocidade.py"""
import datetime as dt
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "coletor"))
import coletor  # noqa: E402

T0 = dt.datetime(2026, 12, 28, 8, 0, 0)


def ponto(seg, la, lo, dist=0, vel=20):
    return {"DataHoraCompleta": (T0 + dt.timedelta(seconds=seg)).isoformat(), "Posicao": {"Latitude": la, "Longitude": lo}, "Distancia": dist, "Velocidade": vel}


def reta(n, passo=10, desde=0, la=-16.3, lo=-48.9):
    """n pontos em linha reta, um a cada 10 s e a cada 55 m, mais ou menos (20 km/h)."""
    return [ponto(desde + i * passo, la + i * .0005, lo, 55.3 if i else 0) for i in range(n)]


def horas(H):
    return [h["DataHoraCompleta"][11:19] for h in H]


@pytest.fixture(autouse=True)
def cidade(monkeypatch):
    monkeypatch.setattr(coletor, "CID", {"slug": "anapolis", "garagem": [-16.38247, -48.96459]})


def test_ponto_do_outro_lado_do_mundo_sai():
    H = reta(20)
    ruins = [ponto(95, 55.86, 55.73, 12422356), ponto(95, 0, 71.3, 8911988), ponto(95, -83.9, 0, 3377045), ponto(95, 0, 0, 0)]
    assert coletor.sem_pontos_longe(H[:10] + ruins + H[10:]) == H


def test_ponto_ruim_sai_mesmo_quando_ha_mais_ruins_do_que_bons():
    H = reta(5)
    assert coletor.sem_pontos_longe(H + [ponto(95, 0, 0)] * 40) == H


def test_nenhum_ponto_da_regiao_sai():
    """Acerto de posição no meio do turno (Anápolis, 28/12/2026: 921 m em 5 s), GPS congelado, buraco de sinal e ida ao aterro."""
    for resto in (reta(15, desde=195, la=-16.2822), reta(15, desde=195, la=-16.24), reta(10, desde=2400, la=-16.5)):
        H = reta(20) + resto
        assert coletor.sem_pontos_longe(H) == H


def test_sem_referencia_da_cidade_ou_sem_posicao_nada_sai(monkeypatch):
    for H in ([], [ponto(0, -16, -48)], [{"DataHoraCompleta": T0.isoformat(), "Posicao": None}, {}] + reta(5), [ponto(0, None, None)]):
        assert coletor.sem_pontos_longe(H) == H
    monkeypatch.setattr(coletor, "CID", {})
    H = [ponto(0, 55.86, 55.73)]
    assert coletor.sem_pontos_longe(H) == H


def test_todas_as_cidades_tem_referencia(monkeypatch):
    for slug, c in coletor.CIDADES.items():
        monkeypatch.setattr(coletor, "CID", dict(c, slug=slug))
        assert coletor.sem_pontos_longe([ponto(0, 55.86, 55.73)]) == [], slug


def test_a_rota_lida_da_inlog_ja_vem_sem_os_pontos_impossiveis(monkeypatch):
    H = reta(20)
    monkeypatch.setattr(coletor, "pegar_json", lambda s, u: [{"RastreamentoHistorico": H[:10] + [ponto(95, 55.86, 55.73, 12422356)] + H[10:]}, {"x": 1}])
    j = coletor.pegar_lista(None, "u")
    assert j == [{"RastreamentoHistorico": H}, {"x": 1}]


def trilha(H):
    tr = [(dt.datetime.fromisoformat(h["DataHoraCompleta"]), (h["Posicao"]["Latitude"], h["Posicao"]["Longitude"])) for h in H]
    return tr, {t: h["Distancia"] / 1000 for (t, _), h in zip(tr, H)}


def test_media_de_dois_caminhoes_nao_soma_a_velocidade_deles():
    a, ka = trilha(reta(361))                 # 1 hora a uns 20 km/h
    b, kb = trilha(reta(361, lo=-48.8))
    um = coletor.andou({"A": a}, {("A", t): k for t, k in ka.items()})
    dois = coletor.andou({"A": a, "B": b}, {**{("A", t): k for t, k in ka.items()}, **{("B", t): k for t, k in kb.items()}})
    assert round(um[0], 1) == 19.9 and um[1] == 1 and round(dois[0], 1) == 39.8 and dois[1] == 2
    assert coletor.vel_media(*um) == coletor.vel_media(*dois) == 19.9


def test_distancia_da_inlog_medida_a_partir_do_ponto_que_saiu_e_refeita():
    H = reta(20)
    H[10]["Distancia"] = 12422343.5            # a INLOG mediu da Rússia até aqui
    tr, k = trilha(H)
    assert round(coletor.andou({"A": tr}, {("A", t): x for t, x in k.items()})[0], 2) == 1.05


def test_salto_dentro_da_regiao_nao_soma_quilometros():
    H = reta(20)
    tr, k = trilha(H[:10] + [ponto(95, -16.5, -48.7, 30000)] + [{**H[10], "Distancia": 30000}] + H[11:])
    assert 0.9 < coletor.andou({"A": tr}, {("A", t): x for t, x in k.items()})[0] < 1.06


def test_ponto_repetido_em_dois_controles_conta_uma_vez():
    tr, k = trilha(reta(20))
    km = {("A", t): x for t, x in k.items()}
    assert coletor.andou({"A": tr + tr}, km) == coletor.andou({"A": tr}, km)


@pytest.mark.parametrize("km, h, sai", [(10, 1, 10.0), (0, 0, None), (5, 0, None), (24960.7, 7.6, None), (81, 1, None), (0, 2, 0.0)])
def test_velocidade_impossivel_nao_e_publicada(km, h, sai):
    assert coletor.vel_media(km, h) == sai


# ---- velocidade de coleta: só o que o caminhão rodou coletando dentro do setor
ANEL = [[-16.301, -48.91], [-16.301, -48.89], [-16.28, -48.89], [-16.28, -48.91]]   # a reta() começa dentro dele


def no_anel(q):
    return coletor.dentro(q, ANEL)


def pos(H):
    return trilha(H)[0]


def medida(H):
    """Os mesmos pontos, com a distância desde o anterior que a INLOG manda."""
    p = [(h["Posicao"]["Latitude"], h["Posicao"]["Longitude"]) for h in H]
    return [dict(h, Distancia=coletor.dist_m(p[max(0, i - 1)], p[i])) for i, h in enumerate(H)]


def test_velocidade_de_coleta_nao_conta_o_caminho_ate_o_setor():
    ida = [ponto(-600 + i * 10, -16.301 - (60 - i) * .0015, -48.9) for i in range(60)]      # 10 min a uns 60 km/h, fora do setor
    coleta = [ponto(i * 10, -16.3 + i * .00025, -48.9) for i in range(61)]                  # 10 min a uns 10 km/h, dentro
    km, h = coletor.coleta_no_setor({"A": pos(ida + coleta)}, no_anel)
    assert coletor.vel_media(km, h) == 10.0
    tr, k = trilha(medida(ida + coleta))
    assert coletor.vel_media(*coletor.andou({"A": tr}, {("A", t): x for t, x in k.items()})) > 30   # a conta de antes


def test_velocidade_de_coleta_nao_conta_passagem_rapida_dentro_do_setor():
    coleta = [ponto(i * 10, -16.3 + i * .00025, -48.9) for i in range(31)]
    rapido = [ponto(300 + i * 10, -16.2925 + i * .0015, -48.9) for i in range(1, 6)]         # uns 60 km/h
    assert coletor.coleta_no_setor({"A": pos(coleta + rapido)}, no_anel) == coletor.coleta_no_setor({"A": pos(coleta)}, no_anel)


def test_velocidade_de_coleta_nao_conta_o_tempo_de_ida_ao_aterro():
    volta = [ponto(7200 + i * 10, -16.2925 + i * .00025, -48.9) for i in range(31)]          # 2 h depois, sem sinal no meio
    antes = [ponto(i * 10, -16.3 + i * .00025, -48.9) for i in range(31)]
    km, h = coletor.coleta_no_setor({"A": pos(antes + volta)}, no_anel)
    assert round(h * 3600) == 600 and coletor.vel_media(km, h) == 10.0


def test_velocidade_de_coleta_conta_a_parada_curta_no_setor():
    H = [ponto(i * 10, -16.3 + i * .00025, -48.9) for i in range(31)] + [ponto(300 + i * 60, -16.2925, -48.9) for i in range(1, 6)]
    km, h = coletor.coleta_no_setor({"A": pos(H)}, no_anel)
    assert round(h * 3600) == 600 and coletor.vel_media(km, h) == 5.0


def test_velocidade_de_coleta_de_dois_caminhoes_e_ponto_repetido():
    a = [ponto(i * 10, -16.3 + i * .00025, -48.9) for i in range(61)]
    b = [ponto(i * 10, -16.3 + i * .00025, -48.905) for i in range(61)]
    assert coletor.vel_media(*coletor.coleta_no_setor({"A": pos(a) * 2, "B": pos(b)}, no_anel)) == 10.0


def test_ainda_nao_chegou_ao_setor_fica_sem_velocidade():
    fora = [ponto(i * 10, -16.5 + i * .0015, -48.9) for i in range(30)]
    assert coletor.vel_media(*coletor.coleta_no_setor({"A": pos(fora)}, no_anel)) is None
    assert coletor.vel_media(*coletor.coleta_no_setor({}, no_anel)) is None


# ---- o dia inteiro, como o coletor monta
DIA = "2026-12-28"
CADASTRO = {"garagem": [-16.38247, -48.96459], "aterro": None, "setores": None}


def monta(monkeypatch, H, aneis, situacao="ATIVO", controles=None, pct=30):
    """montar() com um setor só. H: pontos do controle da INLOG; aneis: polígono do setor; controles: [(caminhão, paradas)], um por controle."""
    linha = {"MacroSetor": "ANAPOLIS - DOMICILIAR", "Setor": "1004 - SEG/QUI - DIURNO", "Turno": "DIURNO", "Situacao": situacao, "Controle": 77, "CodigoSetor": 1,
             "Veiculo": "AN-06", "PorcentagemRound": pct, "DisplayDataInicioAtividade": "28/12 07:50", "DisplayUltimoPeriodico": "28/12 08:10"}
    ctrl = {"DataHoraInicio": "2026-12-28T07:50:00", "Veiculo": {"Identificador": "AN-06"}, "CodigoVeiculo": 9, "SetoresColeta": [{"DataHoraInicio": "2026-12-28T07:50:00"}],
            "RastreamentoHistorico": H}
    ctrls = [dict(ctrl, Veiculo={"Identificador": v}, PontosParada=P) for v, P in controles or [("AN-06", [])]]

    class S:
        def get(self, url, **k):
            j = {"Data": {"Data": [dict(linha)] if DIA in url else []}} if "CarregarGridPorData" in url else ctrls if "CarregarRotaCompleta" in url else []
            return type("R", (), {"status_code": 200, "text": "", "json": staticmethod(lambda: j)})
    monkeypatch.setattr(coletor, "CID", dict(coletor.CIDADES["anapolis"], slug="anapolis"))
    monkeypatch.setattr(coletor, "_RESP", {})
    monkeypatch.setattr(coletor, "GPSX", {})
    monkeypatch.setattr(coletor, "frota_recente", lambda *a: set())
    monkeypatch.setattr(coletor, "aneis_cidade", lambda *a: {"1": aneis})
    return coletor.montar(S(), DIA, CADASTRO, "08:15")[0]


def test_o_dia_montado_traz_a_velocidade_de_coleta_e_diz_que_e_ela(monkeypatch):
    ida = [ponto(-600 + i * 10, -16.301 - (60 - i) * .0015, -48.9) for i in range(60)]
    coleta = [ponto(i * 10, -16.3 + i * .00025, -48.9) for i in range(61)]
    d = monta(monkeypatch, medida(ida + coleta), [ANEL])
    o = d["S"][0]
    assert o["vel"] == 10.0 and d["vc"] == 1
    assert o["dist"] > 10          # a distância continua sendo a do controle inteiro


def test_setor_sem_poligono_fica_sem_velocidade_de_coleta(monkeypatch):
    assert monta(monkeypatch, reta(60), [])["S"][0]["vel"] is None


def test_garagem_dentro_do_setor_nao_conta_como_coleta(monkeypatch):
    g = CADASTRO["garagem"]
    anel = [[g[0] - .05, g[1] - .05], [g[0] - .05, g[1] + .05], [g[0] + .05, g[1] + .05], [g[0] + .05, g[1] - .05]]
    patio = [ponto(-600 + i * 60, g[0], g[1]) for i in range(10)]
    coleta = [ponto(i * 10, g[0] + .01 + i * .00025, g[1]) for i in range(61)]
    assert monta(monkeypatch, patio + coleta, [anel])["S"][0]["vel"] == 10.0


def test_setor_sem_controle_usa_a_mesma_conta(monkeypatch):
    """Achado pelo GPS: a passagem rápida e o tempo fora do setor também não entram."""
    monkeypatch.setattr(coletor, "MADRUGADA", lambda dia: T0 - dt.timedelta(hours=4))
    trechos = [(i * 10, -16.3 + i * .00025) for i in range(75)] + [(3600 + i * 10, -16.3 + i * .00025) for i in range(75)]
    hist = [{"DataHora": (T0 + dt.timedelta(seconds=s)).isoformat(), "Latitude": la * 1e6, "Longitude": -48.9e6, "Velocidade": 10} for s, la in trechos]
    monkeypatch.setattr(coletor, "passagens", lambda *a: [{"IdentificadorVeiculo": "AN-06", "Historico": hist}])
    o = {"s": "1004", "ring": [ANEL], "lin": [["A", [[-16.3, -48.9], [-16.2815, -48.9]]]], "sit": "AGUARDANDO", "veic": []}
    coletor.gps_sem_controle(None, DIA, o, gar=tuple(CADASTRO["garagem"]))
    assert o["sit"] == "GPS" and o["vel"] == 10.0


# ---- paradas longas: a INLOG repete a mesma parada em cada controle do caminhão
def parada(ini, fim, dur, la=-16.295):
    return {"DataHoraInicio": DIA + "T" + ini, "DataHoraFim": DIA + "T" + fim if fim else None, "TempoParado": dur, "Latitude": la * 1e6, "Longitude": -48.9e6}


P1, P2 = parada("08:35:10", "08:42:34", "00:07:24"), parada("08:45:00", "08:54:41", "00:09:41")


def paradas_de(monkeypatch, *controles):
    o = monta(monkeypatch, reta(30), [ANEL], controles=controles)["S"][0]
    return [x[:3] for x in o["par"]], o["stop"]


def test_parada_repetida_em_dois_controles_do_mesmo_caminhao_conta_uma_vez(monkeypatch):
    """Cidade Ocidental 1004, 29/12/2026: 17 min parados apareciam como 34."""
    assert paradas_de(monkeypatch, ("AN-06", [P1, P2]), ("AN-06", [P1, P2])) == ([["08:35", "08:42", 444], ["08:45", "08:54", 581]], 1025)


def test_parada_que_so_um_dos_controles_tem_continua_e_a_lista_fica_na_ordem_da_hora(monkeypatch):
    assert paradas_de(monkeypatch, ("AN-06", [P2]), ("AN-06", [P1, P2])) == ([["08:35", "08:42", 444], ["08:45", "08:54", 581]], 1025)


def test_dois_caminhoes_parados_na_mesma_hora_sao_duas_paradas(monkeypatch):
    assert paradas_de(monkeypatch, ("AN-06", [P1]), ("AN-07", [P1])) == ([["08:35", "08:42", 444]] * 2, 888)


def test_da_mesma_parada_vale_a_medida_mais_longa(monkeypatch):
    """O segundo controle abriu com o caminhão já parado: a parada dele começa depois, mas é a mesma."""
    assert paradas_de(monkeypatch, ("AN-06", [parada("08:37:00", "08:42:34", "00:05:34")]), ("AN-06", [P1])) == ([["08:35", "08:42", 444]], 444)


def test_paradas_seguidas_do_mesmo_caminhao_continuam_separadas(monkeypatch):
    a, b = parada("08:00:00", "08:10:05", "00:10:05"), parada("08:10:00", "08:16:00", "00:06:00")   # uma termina segundos depois de a outra começar
    assert paradas_de(monkeypatch, ("AN-06", [a, b])) == ([["08:00", "08:10", 605], ["08:10", "08:16", 360]], 965)


def test_parada_ainda_aberta_sem_hora_de_fim_nao_se_repete(monkeypatch):
    a = parada("08:35:10", None, "00:07:24")
    assert paradas_de(monkeypatch, ("AN-06", [a]), ("AN-06", [a])) == ([["08:35", "", 444]], 444)
