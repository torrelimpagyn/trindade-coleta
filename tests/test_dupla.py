"""Checagem dupla do percentual da INLOG: a rota só chega à meta com o número dela quando o rastreio do caminhão confirma.
Uso: python -m pytest -q tests/test_dupla.py"""
import pytest

import test_velocidade as tv   # o dia inteiro montado com um setor só
from test_velocidade import cidade  # noqa: F401  (fixture)

coletor = tv.coletor


def setor(pct, pgps, **mais):
    return dict({"s": "2000", "sit": "ATIVO", "pct": pct, "pgps": pgps}, **mais)


def conferido(*a, dia="2026-12-30", **k):
    o = setor(*a, **k)
    coletor.conferir_inlog(o, dia)
    return o


def test_inlog_em_100_com_o_gps_longe_nao_conclui():
    """Trindade 2000, 30/12/2026: INLOG em 100% com um bairro inteiro sem o caminhão passar."""
    o = conferido(100, 71.4)
    assert o["nc"] == 1 and coletor.pct_gps(o) == 71.4
    assert o["pct"] == 100   # o número da INLOG continua guardado, para mostrar a diferença
    assert coletor.encerrou(o, fim=True)


@pytest.mark.parametrize("pct,pgps,vale", [
    (100, 97, 100),      # os dois na meta
    (100, 90, 100),      # dentro da folga do rastreio: confirmado
    (100, 89.9, 89.9),   # fora da folga: vale o rastreio
    (95, 89.9, 89.9),
    (80, 76, 80),        # a mesma conta abaixo da meta: o número não cai de repente quando a INLOG chega a 95
    (80, 60, 60),
    (60, 98, 98),        # o rastreio na frente da INLOG vale como sempre
    (0, 40, 40),
])
def test_quanto_vale(pct, pgps, vale):
    assert coletor.pct_gps(conferido(pct, pgps)) == vale


@pytest.mark.parametrize("pct,pgps,vale", [(100, 50.3, 50.3), (99.92, 54.9, 54.9), (100, 92, 92), (100, 97.6, 97.6), (44.75, 42.3, 42.3), (83.53, 84.1, 84.1)])
def test_coleta_de_hoje_no_registro_de_ontem_vale_so_o_rastreio(pct, pgps, vale):
    """Trindade 2000 e 2004, 30/12/2026: o controle de 29/12 ficou aberto e o caminhão seguiu nele. O 100% é o de ontem: não há folga."""
    assert coletor.pct_gps(conferido(pct, pgps, agd="2026-12-29")) == vale


def test_sem_rastreio_para_comparar_vale_a_inlog():
    """Rota sem percurso cadastrado ou sem nenhum ponto de GPS: não há com o que conferir."""
    o = conferido(100, None)
    assert "nc" not in o and coletor.pct_gps(o) == 100


def test_dia_anterior_a_regra_fica_como_foi_fechado():
    o = conferido(100, 71.4, dia="2026-05-29")
    assert "nc" not in o and coletor.pct_gps(o) == 100


def test_marca_sai_quando_o_rastreio_alcanca():
    o = conferido(100, 71.4)
    o["pgps"] = 96
    coletor.conferir_inlog(o, "2026-12-30")
    assert "nc" not in o and coletor.pct_gps(o) == 100


ROTA = [{"Descricao": "Rota", "Pacmans": [{"CodigoTrecho": 1}, {"CodigoTrecho": 2}], "SetorRotaTrecho": [
    {"Codigo": k, "Sequencia": k, "SetorRotaTrechoPonto": [{"Sequencia": n, "Latitude": int(la * 1e6), "Longitude": int(lo * 1e6)} for n, la in enumerate((-16.3, -16.285))]}
    for k, lo in ((1, -48.9), (2, -48.903))]}]   # duas ruas do mesmo tamanho: o caminhão só passa na primeira


def test_o_dia_montado_ja_sai_conferido(monkeypatch):
    monkeypatch.setattr(coletor, "DUPLA_DESDE", tv.DIA)
    real = coletor.pegar_lista
    monkeypatch.setattr(coletor, "pegar_lista", lambda s, url, *a, **k: ROTA if url == coletor.PLANO.format(c=1, d=tv.DIA) else real(s, url, *a, **k))
    H = [tv.ponto(i * 10, -16.3 + i * .00025, -48.9) for i in range(61)]
    d = tv.monta(monkeypatch, H, [tv.ANEL], pct=100)
    o = d["S"][0]
    assert o["pct"] == 100 and 45 <= o["pgps"] <= 55
    assert d["cf"] == 1 and o["nc"] == 1 and coletor.pct_gps(o) == o["pgps"]


def test_dia_montado_antes_da_regra_nao_leva_a_marca(monkeypatch):
    monkeypatch.setattr(coletor, "DUPLA_DESDE", "2026-12-29")
    d = tv.monta(monkeypatch, tv.reta(30), [tv.ANEL])
    assert "cf" not in d
