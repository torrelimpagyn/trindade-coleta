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
