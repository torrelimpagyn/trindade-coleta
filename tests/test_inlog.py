"""O painel confere com a INLOG: a mesma rota prefixada, o mesmo percentual quando o rastreio confirma, e todo caminhão que está
fazendo um setor aparece, mesmo sem macro aberta. Rotas, setores e caminhões inventados.
Uso: python -m pytest -q tests/test_inlog.py"""
import datetime as dt

import pytest

import test_velocidade as tv
from test_velocidade import cidade  # noqa: F401  (fixture)

coletor = tv.coletor
DIA = tv.DIA   # segunda-feira
LA, LO = -16.3, -48.9


def trecho(cod, *pts, dist=100):
    return {"Codigo": cod, "Sequencia": cod, "Distancia": dist, "SetorRotaTrechoPonto": [{"Sequencia": i, "Latitude": round(a * 1e6), "Longitude": round(b * 1e6)} for i, (a, b) in enumerate(pts)]}


def rota(trechos, tipos, nome="Rota"):
    return {"Descricao": nome, "Pacmans": [dict({"CodigoTrecho": c}, **({"Tipo": t} if t else {})) for c, t in tipos.items()], "SetorRotaTrecho": trechos}


def le(monkeypatch, rotas, feitos=None, desde=DIA):
    monkeypatch.setattr(coletor, "DUPLA_DESDE", desde)
    monkeypatch.setattr(coletor, "pegar_lista", lambda s, u: rotas)
    pac = [dict(p, Cumprido="T" if p["CodigoTrecho"] in (feitos or ()) else "F") for r in rotas for p in r["Pacmans"]]
    monkeypatch.setattr(coletor, "pegar_json", lambda s, u: {"Pacmans": pac})
    return coletor.rota_inlog(None, "1", DIA, feitos is not None)


def km(lin):
    return round(sum(coletor.dist_m(a, b) for _, l in lin for a, b in zip(l, l[1:])))


RETA = [(LA + i * .001, LO) for i in range(5)]


# ---- a rota prefixada
def test_so_conta_o_trecho_que_a_inlog_conta(monkeypatch):
    """DM (macro) e DN (deslocamento) têm ponto de controle, mas não entram no percentual da INLOG: são passagem."""
    r = rota([trecho(k + 1, RETA[k], RETA[k + 1]) for k in range(4)], {1: "DS", 2: "DM", 3: "DN", 4: "DS"})
    lin, _, _, passa, _ = le(monkeypatch, [r])
    assert km(lin) == pytest.approx(2 * 110.6, abs=2)
    assert sum(coletor.dist_m(a, b) for p in passa for a, b in zip(p, p[1:])) == pytest.approx(2 * 110.6, abs=2)


def test_rota_sem_nenhum_ds_continua_com_todos_os_pontos_de_controle(monkeypatch):
    lin = le(monkeypatch, [rota([trecho(1, RETA[0], RETA[1]), trecho(2, RETA[1], RETA[2])], {1: "DN", 2: "DN"})])[0]
    assert km(lin) == pytest.approx(2 * 110.6, abs=2)


def test_trecho_com_um_ponto_so_comeca_onde_o_anterior_terminou(monkeypatch):
    """Valparaíso: a INLOG guarda só o fim de cada trecho. A rota inteira encolhia para menos de 300 m."""
    r = rota([trecho(1, RETA[0])] + [trecho(k + 1, RETA[k]) for k in range(1, 5)], {k: "DS" for k in range(1, 6)})
    assert km(le(monkeypatch, [r])[0]) == pytest.approx(4 * 110.6, abs=3)


def test_trecho_de_um_ponto_depois_de_uma_passagem_tambem_se_liga(monkeypatch):
    r = rota([trecho(1, RETA[0]), trecho(2, RETA[1]), trecho(3, RETA[2]), trecho(4, RETA[3])], {2: "DS", 4: "DS"})
    lin, _, _, passa, _ = le(monkeypatch, [r])
    assert km(lin) == pytest.approx(2 * 110.6, abs=2) and len(passa) == 1


def test_percentual_da_inlog_e_por_distancia(monkeypatch):
    r = rota([trecho(1, RETA[0], RETA[1], dist=300), trecho(2, RETA[1], RETA[2], dist=100), trecho(3, RETA[2], RETA[3], dist=600)], {1: "DS", 2: "DS", 3: "DM"})
    _, pct, _, _, parte = le(monkeypatch, [r], feitos={1, 3})
    assert pct == 75 and not parte


def test_setor_com_rota_por_dia_da_semana_mede_so_a_do_dia(monkeypatch):
    """A INLOG soma as rotas de todos os dias: quem fez a de segunda inteira ficava com metade."""
    a = rota([trecho(1, RETA[0], RETA[1])], {1: "DS"}, "Rota - Segunda")
    b = rota([trecho(2, RETA[2], RETA[3])], {2: "DS"}, "Rota - Quarta")
    _, pct, nomes, _, parte = le(monkeypatch, [a, b], feitos={1})
    assert pct == 100 and nomes == ["Rota - Segunda"] and parte


def test_rota_do_dia_sem_ds_nao_perde_o_que_foi_cumprido(monkeypatch):
    a, b = rota([trecho(1, RETA[0], RETA[1])], {1: "DN"}, "Rota - Segunda"), rota([trecho(2, RETA[2], RETA[3])], {2: "DS"}, "Rota - Quarta")
    lin, pct, *_ = le(monkeypatch, [a, b], feitos={1})
    assert pct == 100 and lin[0][0] == 1


def test_dia_fechado_antes_da_regra_e_refeito_com_a_rota_antiga(monkeypatch):
    r = rota([trecho(k + 1, RETA[k], RETA[k + 1]) for k in range(4)], {1: "DS", 2: "DM", 3: "DN", 4: "DS"})
    assert km(le(monkeypatch, [r], desde="2026-12-29")[0]) == pytest.approx(4 * 110.6, abs=2)


def test_sem_resposta_dos_pontos_de_controle_nao_inventa_zero(monkeypatch):
    a, b = rota([trecho(1, RETA[0], RETA[1])], {1: "DS"}, "Rota - Segunda"), rota([trecho(2, RETA[2], RETA[3])], {2: "DS"}, "Rota - Quarta")
    monkeypatch.setattr(coletor, "pegar_lista", lambda s, u: [a, b]); monkeypatch.setattr(coletor, "pegar_json", lambda s, u: {"Pacmans": []})
    assert coletor.rota_inlog(None, "1", DIA, True)[1] is None


# ---- o percentual que aparece
def valor(pct, pgps, dia="2026-12-30", **mais):
    o = dict({"s": "1", "sit": "ATIVO", "pct": pct, "pgps": pgps}, **mais)
    coletor.conferir_inlog(o, dia)
    return o


@pytest.mark.parametrize("pct, pgps, vale", [
    (91.2, 94.4, 91.2),    # o rastreio confirma: o número é o da INLOG
    (91.2, 94.8, 94.8),    # o rastreio já chegou à meta (94,8% aparece como 95%)
    (92, 96, 96),
    (94.8, 89.8, 89.8),
    (95.4, 99, 95.4),
    (97, 90, 97),
    (82, 78, 82),
    (73, 86.2, 86.2),      # o caminhão passou e a INLOG não registrou
    (100, 71.4, 71.4),     # a INLOG não se confirma
    (0, 3.5, 3.5),         # sem número da INLOG vale o rastreio
    (0, 0, 0),
])
def test_confirmado_mostra_o_numero_da_inlog(pct, pgps, vale):
    o = valor(pct, pgps)
    assert o["vp"] == vale and coletor.pct_gps(o) == vale


def test_rota_do_dia_da_semana_compara_com_a_conta_dela():
    o = valor(77.17, 94, pr=93.1)
    assert o["vp"] == 93.1 and "nc" not in o and o["pct"] == 77.17


def test_agenda_de_ontem_e_setor_sem_macro_valem_o_rastreio():
    assert valor(100, 97, agd="2026-12-29")["vp"] == 97
    assert valor(0, 40, sit="GPS")["vp"] == 40


def test_sem_rastreio_ou_dia_ja_fechado_fica_como_era():
    assert valor(88, None)["vp"] == 88
    assert "vp" not in valor(91.2, 94.8, dia="2026-05-29")


# ---- caminhão fazendo o setor sem macro
ANEL = tv.ANEL
LONGE = [[a, b - .2] for a, b in ANEL]
T0 = tv.T0


def hist(minutos, desde=0, lo=LO, vel=10):
    """Ponto do rastreador a cada 10 s, a uns 10 km/h."""
    return [{"DataHora": (T0 + dt.timedelta(minutes=desde, seconds=i * 10)).isoformat(), "Latitude": round((LA + min(i * .00025 % .036, .036 - i * .00025 % .036)) * 1e6), "Longitude": round(lo * 1e6), "Velocidade": vel}
            for i in range(minutos * 6 + 1)]


def linha(setor="1004 - SEG/QUI - DIURNO", cod=1, sit="AGUARDANDO", **mais):
    return dict({"MacroSetor": "ANAPOLIS - DOMICILIAR", "Setor": setor, "Turno": "DIURNO", "Situacao": sit, "Controle": 0, "CodigoSetor": cod, "Veiculo": None, "PorcentagemRound": 0}, **mais)


def inexistente(v="AN-06", cv=9):
    return {"MacroSetor": "INEXISTENTE", "Setor": "INEXISTENTE", "Situacao": "INEXISTENTE", "Controle": 5, "Veiculo": v, "CodigoVeiculo": cv, "PorcentagemRound": 0,
            "Operacao": "ANAPOLIS - DOMICILIAR - AO - 001", "DisplayDataInicioAtividade": "28/12 08:00"}


PLANO = [rota([trecho(1, (LA, LO), (LA + .015, LO))], {1: "DS"})]


def dia_montado(monkeypatch, grade, historico=(), controles=(), catalogo=None, aneis=None, passagens=(), at="final", gpsx=None, plano=None, desde=DIA, quem="AN-06", ontem=(), amanha=None, inteiro=False):
    """historico: rastreador completo do caminhão, ou {código: pontos} (None: a INLOG não respondeu); passagens: quem a INLOG viu em volta da rota;
    amanha: grade do dia seguinte (sem dizer: a mesma do dia, com os setores do catálogo); inteiro: devolve tudo o que montar devolveu."""
    if amanha is None:
        amanha = [*grade, *(linha(x["Setor"], cod=x["CodigoSetor"], Turno=x.get("Turno")) for x in (catalogo or {}).values())]

    def rastreador(url):
        h = historico.get(url.split("codigoVeiculo=")[1].split("&")[0]) if isinstance(historico, dict) else historico
        if h is None:
            raise coletor.requests.ConnectionError("fora")
        return [dict(x) for x in h]

    def planejada():
        if plano == "falha":
            raise coletor.requests.ConnectionError("fora")
        return plano or PLANO

    class S:
        def get(self, url, **k):
            j = ({"Data": {"Data": [dict(x) for x in (grade if DIA in url else ontem if "2026-12-27" in url else amanha if "2026-12-29" in url else [])]}} if "CarregarGridPorData" in url else list(controles.get(url[-10:], ()) if isinstance(controles, dict) else controles) if "CarregarRotaCompleta" in url
                 else rastreador(url) if "CarregarHistoricoVeiculoPorData" in url else planejada() if "CarregarRotasPlanejadas" in url
                 else [{"IdentificadorVeiculo": quem, "Historico": [dict(h) for h in passagens]}] if "BuscarPassagens" in url else {} if "Detalhes" in url else [])
            return type("R", (), {"status_code": 200, "text": "", "json": staticmethod(lambda: j)})
    monkeypatch.setattr(coletor, "CID", dict(coletor.CIDADES["anapolis"], slug="anapolis"))
    monkeypatch.setattr(coletor, "_RESP", {}); monkeypatch.setattr(coletor, "GPSX", {} if gpsx is None else gpsx); monkeypatch.setattr(coletor, "DUPLA_DESDE", desde)
    monkeypatch.setattr(coletor, "frota_recente", lambda *a: set())
    monkeypatch.setattr(coletor, "setores_recentes", lambda *a: catalogo or {})
    monkeypatch.setattr(coletor, "aneis_cidade", lambda *a: aneis or {"1": [ANEL]})
    d = coletor.montar(S(), DIA, tv.CADASTRO, at)[0]
    L = d["S"]
    assert len({o["s"] for o in L}) == len(L), "setor repetido no painel"
    return d if inteiro else {o["s"]: o for o in L}


def controle(H, fim=None):
    return {"DataHoraInicio": "2026-12-28T08:00:00", "DataHoraFinalizacao": fim, "Veiculo": {"Identificador": "AN-06"}, "CodigoVeiculo": 9,
            "SetoresColeta": [{"DataHoraInicio": "2026-12-28T08:00:00"}], "RastreamentoHistorico": H}


@pytest.mark.parametrize("fim, sit", [(None, "ATIVO"), ("2026-12-28T09:00:00", "EXECUTADO")])
def test_setor_fora_da_agenda_aparece_como_rota(monkeypatch, fim, sit):
    """A INLOG lista "FORA AGENDA" quando a macro é aberta num setor que não era do dia."""
    g = [linha("1002 - TER/QUI - NOTURNO", sit="FORA AGENDA", Turno=None, Controle=7, Veiculo="AN-06", CodigoVeiculo=9, DisplayDataInicioAtividade="28/12 08:00")]
    o = dia_montado(monkeypatch, g, controles=[controle([tv.ponto(i * 10, LA + i * .00025, LO) for i in range(61)], fim)])["1002"]
    assert o["sit"] == sit and o["fp"] == 1 and o["pgps"] > 90


def test_fora_da_agenda_de_hoje_vale_mais_que_a_linha_aguardando_do_mesmo_setor(monkeypatch):
    g = [linha(), linha(sit="FORA AGENDA", Turno=None, Controle=7, Veiculo="AN-06", CodigoVeiculo=9, DisplayDataInicioAtividade="28/12 08:00")]
    o = dia_montado(monkeypatch, g, controles=[controle([tv.ponto(i * 10, LA + i * .00025, LO) for i in range(61)])])["1004"]
    assert o["sit"] == "ATIVO" and o["veic"] == ["AN-06"]


def test_setor_da_programacao_feito_sem_macro_aparece_mesmo_depois_que_o_caminhao_saiu(monkeypatch):
    """12 min coletando e 60% da rota, horas atrás: antes o setor voltava para aguardando assim que o caminhão saía."""
    g = [linha(), inexistente()]
    for at in ("12:00", "final"):
        o = dia_montado(monkeypatch, g, passagens=hist(12)[:73], at=at)["1004"]
        assert (o["sit"], o["veic"]) == ("GPS", ["AN-06"]) and o["vp"] == o["pgps"] > 50, at


def test_setor_que_nao_e_do_dia_feito_sem_macro_aparece(monkeypatch):
    """Timóteo 1004, 30/12/2026: o caminhão estava em INEXISTENTE na INLOG e fez mais da metade de um setor de outro dia."""
    d = dia_montado(monkeypatch, [linha("2001 - SEG/QUI - DIURNO", cod=2), inexistente()], hist(20), catalogo={"1004": {"CodigoSetor": 1, "Setor": "1004 - TER/SEX - DIURNO"}},
                    aneis={"1": [ANEL], "2": [LONGE]})
    o = d["1004"]
    assert (o["sit"], o["fonte"], o["fp"], o["veic"], o["turno"], o["pct"]) == ("GPS", "gps", 1, ["AN-06"], "DIURNO", 0)
    assert o["vp"] == o["pgps"] > 90 and o["gps"] and o["lin"] and o["entrada"] == "08:00"
    assert d["2001"]["sit"] == "AGUARDANDO"


@pytest.mark.parametrize("caso", ["pouco tempo", "area ja programada", "com macro em outro setor", "rapido"])
def test_quem_so_passou_nao_vira_rota(monkeypatch, caso):
    g, an, ctl = [linha("2001 - SEG/QUI - DIURNO", cod=2), inexistente()], {"1": [ANEL], "2": [LONGE]}, []
    h = hist(20)
    if caso == "pouco tempo":
        h = hist(9)
    if caso == "rapido":
        h = hist(20, vel=50)
    if caso == "area ja programada":
        an["2"] = [ANEL]
    if caso == "com macro em outro setor":   # controle aberto no 2001, ao lado: nesse tempo ele está fazendo o 2001
        g[0].update(Situacao="ATIVO", Controle=7, Veiculo="AN-06", CodigoVeiculo=9, DisplayDataInicioAtividade="28/12 08:00")
        an["2"] = [ANEL]
        ctl = [controle([tv.ponto(i * 10, LA + i * .00025 % .018, LO) for i in range(121)])]
    d = dia_montado(monkeypatch, g, h, ctl, catalogo={"1004": {"CodigoSetor": 1, "Setor": "1004 - TER/SEX - DIURNO"}}, aneis=an)
    assert "1004" not in d


def test_falha_ao_procurar_fora_da_programacao_nao_derruba_o_painel(monkeypatch):
    monkeypatch.setattr(coletor, "fora_da_programacao", lambda *a, **k: 1 / 0)
    assert "1004" in dia_montado(monkeypatch, [linha()])


def test_setor_da_noite_feito_de_manha_sem_macro_aparece(monkeypatch):
    """A conferência do setor só começava 4 h antes do turno dele."""
    g = [linha("1004 - SEG/QUI - NOTURNO", Turno="NOTURNO"), inexistente()]
    o = dia_montado(monkeypatch, g, hist(20), passagens=hist(20), at="09:00")["1004"]
    assert o["sit"] == "GPS"


def test_catalogo_de_setores_vem_das_grades_das_duas_ultimas_semanas(monkeypatch, tmp_path):
    monkeypatch.setattr(coletor, "CACHE", str(tmp_path)); monkeypatch.setattr(coletor, "_RESP", {})
    monkeypatch.setattr(coletor, "CID", dict(coletor.CIDADES["anapolis"], slug="anapolis"))
    G = {"2026-12-25": [linha("1004 - TER/SEX - DIURNO", cod=5), linha("DESCARTE MACRO", cod=6)], "2026-12-22": [linha("1004 - TER/SEX - DIURNO", cod=4), dict(linha("3001 - X", cod=8), MacroSetor="JATAI - DOMICILIAR")]}
    pedidos = []

    class S:
        def get(self, url, **k):
            pedidos.append(url); d = url[-10:]
            return type("R", (), {"status_code": 200, "text": "", "json": staticmethod(lambda: {"Data": {"Data": G.get(d, [])}})})
    coletor.frota_recente(S(), DIA)
    n = len(pedidos)
    c = coletor.setores_recentes(S(), DIA)
    assert {k: v["CodigoSetor"] for k, v in c.items()} == {"1004": 5} and len(pedidos) == n   # o mais novo, sem baixar de novo


# ---- revisão de 31/12
FORA = {"1004": {"CodigoSetor": 1, "Setor": "1004 - TER/SEX - DIURNO"}}
DOIS = {"1": [ANEL], "2": [LONGE]}
G2 = linha("2001 - SEG/QUI - DIURNO", cod=2)
NOITE = linha("9001 - DIARIO - NOTURNO", cod=99, Turno="NOTURNO")   # a cidade tem turno da noite


def test_macro_aberta_depois_nao_repete_o_setor(monkeypatch):
    x = {}
    assert dia_montado(monkeypatch, [G2, inexistente()], hist(20), catalogo=FORA, aneis=DOIS, at="09:00", gpsx=x)["1004"]["sit"] == "GPS"
    g = [G2, linha("1004 - TER/SEX - DIURNO", sit="FORA AGENDA", Turno=None, Controle=7, Veiculo="AN-06", CodigoVeiculo=9, DisplayDataInicioAtividade="28/12 08:00")]
    o = dia_montado(monkeypatch, g, hist(20), [controle([tv.ponto(i * 10, LA + i * .00025, LO) for i in range(61)])], catalogo=FORA, aneis=DOIS, at="09:05", gpsx=x)["1004"]
    assert o["sit"] == "ATIVO"


def test_caminhao_sem_resposta_nao_apaga_o_setor_dos_outros(monkeypatch):
    x, g = {}, [G2, inexistente(), inexistente("AN-07", 77)]
    assert dia_montado(monkeypatch, g, {"9": hist(20), "77": None}, catalogo=FORA, aneis=DOIS, at="09:00", gpsx=x)["1004"]["veic"] == ["AN-06"]
    for k in x:   # a conferência guardada venceu, e agora quem não responde é o próprio caminhão do setor: fica o último resultado
        x[k]["t"] = 0
    assert dia_montado(monkeypatch, g, {"9": None, "77": []}, catalogo=FORA, aneis=DOIS, at="09:20", gpsx=x)["1004"]["veic"] == ["AN-06"]


def test_caminhao_atravessando_o_setor_nao_e_coleta(monkeypatch):
    """Trânsito a uns 27 km/h, com paradas: muitos pontos lentos seguidos, mas o caminhão só está passando."""
    h = [dict(p, Latitude=round((LA + abs((i * .00068) % .036 - .018)) * 1e6), Velocidade=20 if i % 3 else 40) for i, p in enumerate(hist(20))]
    assert "1004" not in dia_montado(monkeypatch, [G2, inexistente()], h, catalogo=FORA, aneis=DOIS)
    curta = [rota([trecho(1, (LA, LO), (LA + .015, LO)), trecho(2, (LA, LO + .008), (LA + .015, LO + .008)), trecho(3, (LA, LO - .008), (LA + .015, LO - .008)), trecho(4, (LA, LO + .004), (LA + .015, LO + .004)),
                         trecho(5, (LA, LO - .004), (LA + .015, LO - .004)), trecho(6, (LA + .001, LO + .006), (LA + .015, LO + .006))], {k: "DS" for k in range(1, 7)})]
    assert dia_montado(monkeypatch, [linha(), inexistente()], passagens=h, plano=curta)["1004"]["sit"] == "AGUARDANDO"


def test_fim_do_turno_da_noite_anterior_nao_vira_coleta_de_hoje(monkeypatch):
    noite = hist(100, desde=-300)                      # 03:00 às 04:40, sem passar pela garagem, em cidade com turno da noite
    assert "1004" not in dia_montado(monkeypatch, [G2, NOITE, inexistente()], noite, catalogo=FORA, aneis=DOIS)
    g = tv.CADASTRO["garagem"]
    patio = [dict(p, Latitude=round(g[0] * 1e6), Longitude=round(g[1] * 1e6)) for p in hist(10, desde=-60)]
    o = dia_montado(monkeypatch, [G2, NOITE, inexistente()], noite + patio + hist(20), catalogo=FORA, aneis=DOIS)["1004"]
    assert o["entrada"] == "08:00"                     # depois de passar pela garagem, é coleta de hoje


def test_caminhao_que_saiu_da_garagem_antes_das_4h_conta(monkeypatch):
    g = tv.CADASTRO["garagem"]
    patio = [dict(p, Latitude=round(g[0] * 1e6), Longitude=round(g[1] * 1e6)) for p in hist(20, desde=-300)]
    assert "1004" in dia_montado(monkeypatch, [G2, NOITE, inexistente()], patio + hist(60, desde=-265), catalogo=FORA, aneis=DOIS)


@pytest.mark.parametrize("quem", ["operacao de servicos", "macro aberta em servicos"])
def test_caminhao_de_servicos_nao_vira_rota_domiciliar(monkeypatch, quem):
    if quem == "operacao de servicos":
        g = [G2, dict(inexistente(), Operacao="ANAPOLIS - SERVICOS ESPECIAIS - AO - 009")]
    else:
        g = [G2, inexistente(), dict(linha("CATA TRECO", cod=30, sit="ATIVO"), MacroSetor="ANAPOLIS - SERVICOS", Controle=8, Veiculo="AN-06", CodigoVeiculo=9)]
    assert "1004" not in dia_montado(monkeypatch, g, hist(20), catalogo=FORA, aneis=DOIS)


def test_fora_da_agenda_aberta_depois_da_meia_noite_ainda_e_de_hoje(monkeypatch):
    g = [linha(Turno="NOTURNO"), linha(sit="FORA AGENDA", Turno=None, Controle=7, Veiculo="AN-06", CodigoVeiculo=9, DisplayDataInicioAtividade="29/12 00:30")]
    c = dict(controle([tv.ponto(59400 + i * 10, LA + i * .00025, LO) for i in range(61)]), DataHoraInicio="2026-12-29T00:30:00", SetoresColeta=[{"DataHoraInicio": "2026-12-29T00:30:00"}])
    assert dia_montado(monkeypatch, g, controles=[c])["1004"]["sit"] == "ATIVO"


def test_setor_com_rota_por_dia_feito_em_outro_dia_mede_a_rota_que_foi_feita(monkeypatch):
    p = [rota([trecho(1, (LA, LO), (LA + .015, LO))], {1: "DS"}, "Rota - Terça"), rota([trecho(2, (LA, LO + .005), (LA + .015, LO + .005))], {2: "DS"}, "Rota - Sexta")]
    o = dia_montado(monkeypatch, [G2, inexistente()], hist(20), catalogo=FORA, aneis=DOIS, plano=p)["1004"]
    assert o["pgps"] > 90 and o["rotas"] == ["Rota - Terça"]


def test_dia_fechado_antes_da_regra_nao_ganha_setor(monkeypatch):
    assert "1004" not in dia_montado(monkeypatch, [G2, inexistente()], hist(20), catalogo=FORA, aneis=DOIS, desde="2026-12-29")


@pytest.mark.parametrize("pgps", [70, 89.8, 90, 94.4, 94.5, 96, 100])
def test_rota_finalizada_nao_volta_a_incompleta_quando_a_inlog_registra_mais(pgps):
    feita = [int(valor(p / 10, pgps)["vp"] + .5) >= 95 for p in range(1, 1001)]
    assert feita == sorted(feita)


def test_previsao_segue_o_numero_que_aparece(monkeypatch):
    """Rastreio em 92% e INLOG em 88%: a hora prevista era a de o rastreio chegar a 95%, e a rota passava dela abaixo da meta."""
    monkeypatch.setattr(coletor, "previsao", lambda *a: {"ritmo": 10, "eta": "23:50"})
    monkeypatch.setattr(coletor, "cobertura", lambda *a, **k: 92.0)
    ve = lambda pct: dia_montado(monkeypatch, [linha(sit="ATIVO", Controle=7, Veiculo="AN-06", CodigoVeiculo=9, PorcentagemRound=pct, DisplayDataInicioAtividade="28/12 08:00")],
                                 controles=[controle([tv.ponto(i * 10, LA + i * .00025, LO) for i in range(61)])], at="09:00")["1004"]
    o = ve(88)
    assert (o["vp"], o["eta"]) == (88, "00:14")
    assert "eta" not in ve(97) and ve(60)["eta"] == "23:50"


# ---- segunda revisão de 31/12
VELHO = "2026-12-29"


def test_dia_antigo_refeito_nao_ganha_caminhao_nem_setor(monkeypatch):
    o = dia_montado(monkeypatch, [linha(), linha("2001 - SEG/QUI - DIURNO", cod=2, sit="EXECUTADO", Veiculo="AN-01", CodigoVeiculo=1), inexistente("LG-006", 77)], passagens=hist(40), quem="LG-006", desde=VELHO)
    assert o["1004"]["sit"] == "AGUARDANDO"
    g = [linha("1001 - SEG/QUI - NOTURNO", sit="EXECUTADO", PorcentagemRound=62.5, Controle=7, Veiculo="AN-01", CodigoVeiculo=1, DisplayDataInicioAtividade="29/12 00:30")]
    assert dia_montado(monkeypatch, g, desde=VELHO) == {}


def vencer(x):
    for k in x:
        x[k]["t"] = 0


def test_fechamento_usa_o_ultimo_resultado_de_quem_nao_respondeu(monkeypatch):
    x, g = {}, [G2, inexistente()]
    dia_montado(monkeypatch, g, hist(20), catalogo=FORA, aneis=DOIS, at="09:00", gpsx=x)
    o = dia_montado(monkeypatch, g, {}, catalogo=FORA, aneis=DOIS, gpsx=x)["1004"]
    assert o["veic"] == ["AN-06"] and "vivo" not in o and "eta" not in o


def travessia(minutos, desde):
    """Zigue-zague a uns 20 km/h, devagar o bastante para parecer coleta."""
    return [dict(p, Latitude=round((LA + min(i * .0005 % .036, .036 - i * .0005 % .036)) * 1e6), Velocidade=20) for i, p in enumerate(hist(minutos, desde=desde))]


def test_atravessar_o_setor_mais_tarde_nao_apaga_a_coleta_da_manha(monkeypatch):
    h = hist(20) + travessia(15, 300)
    assert dia_montado(monkeypatch, [G2, inexistente()], h, catalogo=FORA, aneis=DOIS)["1004"]["gps"][0][2] == "08:20"
    # setor da grade, 14% da rota de manhã
    longa = [rota([trecho(1, (LA, LO), (LA + .015, LO))] + [trecho(k, (LA + .001, LO + .0012 * k), (LA + .015, LO + .0012 * k)) for k in range(2, 8)], {k: "DS" for k in range(1, 8)})]
    assert dia_montado(monkeypatch, [linha(), inexistente()], passagens=hist(15) + travessia(15, 300), plano=longa)["1004"]["sit"] == "GPS"


def test_sem_resposta_do_rastreador_mantem_a_noite_e_a_coleta_antes_da_hora(monkeypatch):
    noite, x = hist(90, desde=-300), {}
    g = [linha(), NOITE, inexistente()]
    assert dia_montado(monkeypatch, g, noite, passagens=noite, at="07:00", gpsx=x)["1004"]["sit"] == "AGUARDANDO"
    vencer(x)
    assert dia_montado(monkeypatch, g, {}, passagens=noite, at="07:10", gpsx=x)["1004"]["sit"] == "AGUARDANDO"
    x, g = {}, [linha("1004 - SEG/QUI - NOTURNO", Turno="NOTURNO"), inexistente()]
    for h in (hist(20), {}):
        assert dia_montado(monkeypatch, g, h, passagens=hist(20), at="09:00", gpsx=x)["1004"]["sit"] == "GPS"
        vencer(x)


def test_rota_sem_resposta_nao_apaga_o_setor_que_ja_aparecia(monkeypatch):
    x, g = {}, [G2, inexistente()]
    dia_montado(monkeypatch, g, hist(20), catalogo=FORA, aneis=DOIS, at="09:00", gpsx=x); vencer(x)
    assert "1004" in dia_montado(monkeypatch, g, hist(20), catalogo=FORA, aneis=DOIS, at="09:10", gpsx=x, plano="falha")


def test_dois_caminhoes_no_setor_e_um_sem_resposta(monkeypatch):
    p = [rota([trecho(1, (LA, LO), (LA + .015, LO)), trecho(2, (LA, LO + .005), (LA + .015, LO + .005))], {1: "DS", 2: "DS"})]
    x, g, h = {}, [G2, inexistente(), inexistente("AN-07", 77)], {"9": hist(20), "77": hist(20, lo=LO + .005)}
    assert dia_montado(monkeypatch, g, h, catalogo=FORA, aneis=DOIS, at="09:00", gpsx=x, plano=p)["1004"]["veic"] == ["AN-06", "AN-07"]
    vencer(x)
    assert dia_montado(monkeypatch, g, dict(h, **{"77": None}), catalogo=FORA, aneis=DOIS, at="09:10", gpsx=x, plano=p)["1004"]["veic"] == ["AN-06", "AN-07"]


def test_macro_de_servicos_a_tarde_nao_apaga_a_coleta_da_manha(monkeypatch):
    g = [G2, inexistente(), dict(linha("CATA TRECO", cod=30, sit="ATIVO"), MacroSetor="ANAPOLIS - SERVICOS", Controle=8, Veiculo="AN-06", CodigoVeiculo=9, DisplayDataInicioAtividade="28/12 14:00")]
    assert dia_montado(monkeypatch, g, hist(20), catalogo=FORA, aneis=DOIS)["1004"]["veic"] == ["AN-06"]
    g[2]["DisplayDataInicioAtividade"] = "28/12 07:50"
    assert "1004" not in dia_montado(monkeypatch, g, hist(20), catalogo=FORA, aneis=DOIS)


def test_parado_desde_antes_das_4h_ja_terminou_a_noite(monkeypatch):
    rua = hist(11, desde=-300)
    parado = [dict(rua[-1], DataHora=(T0 + dt.timedelta(minutes=-289 + k)).isoformat(), Velocidade=0) for k in range(1, 65)]
    assert "1004" in dia_montado(monkeypatch, [G2, NOITE, inexistente()], rua + parado + hist(150, desde=-224), catalogo=FORA, aneis=DOIS)


def test_macro_de_servicos_no_lugar_da_linha_do_caminhao(monkeypatch):
    g = [G2, dict(linha("CATA TRECO", cod=30, sit="ATIVO"), MacroSetor="ANAPOLIS - SERVICOS", Controle=8, Veiculo="AN-06", CodigoVeiculo=9, DisplayDataInicioAtividade="28/12 14:00")]
    assert dia_montado(monkeypatch, g, hist(20), catalogo=FORA, aneis=DOIS)["1004"]["veic"] == ["AN-06"]


@pytest.mark.parametrize("min_atras, fim, conta", [(5, False, False), (45, False, True), (5, True, True)])
def test_rota_sem_macro_ainda_coletando_nao_conta_como_incompleta(min_atras, fim, conta):
    """O calendário do Histórico contava como incompleta a rota sem macro com o caminhão ainda na rua."""
    h = (dt.datetime.now(coletor.TZ) - dt.timedelta(minutes=min_atras)).strftime("%H:%M")
    assert coletor.encerrou({"sit": "GPS", "pct": 0, "pgps": 60, "vp": 60, "fim_gps": h}, fim) == conta


def test_cidade_sem_turno_da_noite_comeca_a_manha_de_madrugada(monkeypatch):
    """Trindade, 31/12/2026: o turno da manhã sai antes das 02h e segue até as 08h. Era tomado pelo fim da noite, e as rotas sumiam."""
    h = hist(300, desde=-420)   # 01:00 às 06:00, sem passar pela garagem
    for at in ("09:00", "final"):
        o = dia_montado(monkeypatch, [linha("1004 - DIARIA - MATUTINO", Turno="MATUTINO"), inexistente()], h, passagens=h, at=at)["1004"]
        assert (o["sit"], o["veic"]) == ("GPS", ["AN-06"]) and o["vp"] > 90
    assert "1004" in dia_montado(monkeypatch, [G2, inexistente()], h, catalogo=FORA, aneis=DOIS)


# ---- a manhã que começa de madrugada (Trindade, 31/12/2026): a INLOG lança a macro na agenda do dia anterior
def madrugada(inicio, pct=98.9, nome="1004 - SEG/QUI/SAB - MATUTINO"):
    """(grade de ontem, controle) da macro aberta em inicio, com a rota inteira feita em seguida."""
    t0 = dt.datetime.fromisoformat(inicio)
    H = [dict(tv.ponto(0, LA + i * .00025, LO), DataHoraCompleta=(t0 + dt.timedelta(seconds=i * 10)).isoformat()) for i in range(61)]
    c = dict(controle(H, (t0 + dt.timedelta(hours=1)).isoformat()), DataHoraInicio=inicio, SetoresColeta=[{"DataHoraInicio": inicio}])
    return [linha(nome, Turno="MATUTINO", sit="EXECUTADO", Controle=7, Veiculo="AN-06", CodigoVeiculo=9, PorcentagemRound=pct, DisplayDataInicioAtividade=t0.strftime("%d/%m %H:%M"))], c


@pytest.mark.parametrize("inicio, hora", [("2026-12-28T00:14:00", "00:14"), ("2026-12-27T23:17:00", "23:17"), ("2026-12-28T01:35:00", "01:35")])
def test_manha_de_madrugada_usa_a_macro_e_o_numero_da_inlog(monkeypatch, inicio, hora):
    ontem, c = madrugada(inicio)
    o = dia_montado(monkeypatch, [linha("1004 - SEG/QUI/SAB - MATUTINO", Turno="MATUTINO")], controles=[c], ontem=ontem)["1004"]
    assert (o["sit"], o["veic"], o["agd"], o["vp"], o["cedo"]) == ("EXECUTADO", ["AN-06"], "2026-12-27", 98.9, hora)
    assert o["pgps"] > 90 and "nc" not in o
    assert o["entrada"] == o["gps"][0][1] == "04:00"   # o dia do painel vai das 04h às 04h: hora de antes disso cairia no fim do turno


def test_manha_de_madrugada_em_setor_de_todo_dia_vale_o_rastreio(monkeypatch):
    """O número da INLOG pode somar a coleta de ontem do mesmo setor."""
    ontem, c = madrugada("2026-12-28T01:06:00", pct=100, nome="1004 - DIARIA - MATUTINO")
    c["RastreamentoHistorico"] = c["RastreamentoHistorico"][:40]
    o = dia_montado(monkeypatch, [linha("1004 - DIARIA - MATUTINO", Turno="MATUTINO")], controles=[c], ontem=ontem)["1004"]
    assert o["vp"] == o["pgps"] < 80


@pytest.mark.parametrize("noite", ["NOTURNO", "INTEGRAL"])
def test_cidade_com_turno_da_noite_nao_pega_a_macro_da_madrugada(monkeypatch, noite):
    """Valparaíso chama de INTEGRAL o setor que roda à noite."""
    ontem, c = madrugada("2026-12-28T00:14:00")
    assert dia_montado(monkeypatch, [linha("1004 - SEG/QUI/SAB - MATUTINO", Turno="MATUTINO"), linha("9001 - DIARIO - " + noite, cod=99, Turno=noite)], controles=[c], ontem=ontem)["1004"]["sit"] == "AGUARDANDO"


def test_manha_de_madrugada_sem_macro_conta_desde_a_meia_noite(monkeypatch):
    p = [rota([trecho(1, (LA, LO), (LA + .015, LO)), trecho(2, (LA, LO + .005), (LA + .015, LO + .005))], {1: "DS", 2: "DS"})]
    h = hist(40, desde=-450, lo=LO + .005) + hist(20, desde=-200)   # 00:30 numa rua, 04:40 na outra
    m = linha("1004 - DIARIA - MATUTINO", Turno="MATUTINO")
    o = dia_montado(monkeypatch, [m, inexistente()], h, passagens=h, plano=p)["1004"]
    assert o["pgps"] > 90 and (o["cedo"], o["entrada"]) == ("00:30", "04:00")
    assert 40 < dia_montado(monkeypatch, [m, NOITE, inexistente()], h, passagens=h, plano=p)["1004"]["pgps"] < 60


def test_fechamento_nao_conta_a_manha_seguinte(monkeypatch):
    """A INLOG guarda no dia a macro que a manhã seguinte abriu de madrugada: ela é do dia seguinte, e contaria nos dois."""
    for inicio in ("2026-12-29T01:35:00", "2026-12-28T23:17:00"):
        g, c = madrugada(inicio, nome="1004 - TER/QUI/SAB - MATUTINO")
        g[0]["Turno"] = ""
        assert "1004" not in dia_montado(monkeypatch, g, controles={DIA: [c]})
        assert dia_montado(monkeypatch, g, controles={DIA: [c]}, at="23:50")["1004"]["fp"] == 1   # ao vivo o caminhão continua aparecendo
        assert "1004" in dia_montado(monkeypatch, [g[0], NOITE], controles={DIA: [c]})   # com turno da noite, é do próprio dia


def test_fechamento_do_setor_diario_fica_com_a_coleta_do_proprio_dia(monkeypatch):
    """Trindade 2000, 30/12/2026: a coleta das 04:23 estava na agenda de 29/12, e a de 30/12 trazia a das 01:06 de 31/12."""
    nome = "1004 - DIARIA - MATUTINO"
    g, seguinte = madrugada("2026-12-29T01:06:00", pct=100, nome=nome)
    ontem, c = madrugada("2026-12-28T04:23:00", pct=60, nome=nome)
    c["RastreamentoHistorico"] = c["RastreamentoHistorico"][:40]
    o = dia_montado(monkeypatch, g, controles={DIA: [seguinte], "2026-12-27": [c]}, ontem=ontem)["1004"]
    assert (o["gps"][0][1], o["agd"], o["pct"]) == ("04:23", "2026-12-27", 60) and o["vp"] == o["pgps"] < 80
    c = dict(c, DataHoraInicio="2026-12-28T18:13:00", RastreamentoHistorico=[dict(h, DataHoraCompleta=h["DataHoraCompleta"].replace("T04:", "T18:")) for h in c["RastreamentoHistorico"]], SetoresColeta=[])
    o = dia_montado(monkeypatch, g, controles={DIA: [c, seguinte]})["1004"]   # as duas na agenda do dia: o número da INLOG mistura
    assert len(o["gps"]) == 1 and o["vp"] == o["pgps"] < 80


def test_fechamento_sem_macro_nao_acha_a_manha_seguinte_pelo_gps(monkeypatch):
    h = hist(130, desde=1030)   # 01:10 às 03:20 do dia seguinte
    fora = {"1004": {"CodigoSetor": 1, "Setor": "1004 - TER/QUI/SAB - MATUTINO", "Turno": "MATUTINO"}}
    g = [linha("2004 - DIARIA - DIURNO", cod=2), inexistente()]
    assert "1004" not in dia_montado(monkeypatch, g, h, catalogo=fora, aneis=DOIS)
    assert "1004" in dia_montado(monkeypatch, [*g, NOITE], h, catalogo=fora, aneis=DOIS)
    m = [linha("1004 - DIARIA - MATUTINO", Turno="MATUTINO"), inexistente()]
    assert dia_montado(monkeypatch, m, h, passagens=h)["1004"]["sit"] == "AGUARDANDO"
    assert dia_montado(monkeypatch, [*m, NOITE], h, passagens=h)["1004"]["sit"] == "GPS"


def test_manha_de_madrugada_com_garagem_e_rastreador_completo(monkeypatch):
    """O rastreador do caminhão é juntado ao do controle depois, e não pode trazer de volta a hora de antes das 04h."""
    ontem, c = madrugada("2026-12-28T01:35:00")
    patio = [dict(tv.ponto(0, *tv.CADASTRO["garagem"]), DataHoraCompleta="2026-12-28T01:%02d:00" % m) for m in range(20, 30)]
    c["RastreamentoHistorico"] = patio + c["RastreamentoHistorico"]
    h = hist(20, desde=-350)   # 02:10 às 02:30
    o = dia_montado(monkeypatch, [linha("1004 - SEG/QUI/SAB - MATUTINO", Turno="MATUTINO")], controles=[c], ontem=ontem, passagens=h, at="09:00")["1004"]
    assert o.get("trk") == ["AN-06"] and [g[1:3] for g in o["gps"]] == [["04:00", "04:00"]]
    assert (o["saida"], o["cedo"], o["entrada"]) == ("04:00", "01:35", "04:00") and o["scedo"] == "01:35"


# ---- a manhã aberta na véspera conta num dia só, e o peso vai junto
MANHA_1004 = linha("1004 - TER/QUI/SAB - MATUTINO", Turno="MATUTINO")


@pytest.mark.parametrize("inicio", ["2026-12-28T23:17:00", "2026-12-29T01:06:00"])
@pytest.mark.parametrize("amanha, fica", [([MANHA_1004], False), ([MANHA_1004, NOITE], True), ([linha("2004 - DIARIA - MATUTINO", cod=2)], True), ([], True)])
def test_a_vespera_so_larga_a_coleta_que_o_dia_seguinte_pega(monkeypatch, inicio, amanha, fica):
    """Se o dia seguinte tem turno da noite, ou nem tem o setor, ele não pega a coleta: sem isto ela sumia dos dois."""
    g, c = madrugada(inicio, nome=MANHA_1004["Setor"])
    d = dia_montado(monkeypatch, g, controles={DIA: [c]}, amanha=amanha, inteiro=True)
    assert (d["S"][0]["sit"] == "EXECUTADO") == fica and d.get("sg") == (None if fica else ["1004"])


@pytest.mark.parametrize("turno", ["MATUTINO", "MANHA"])
def test_manha_com_qualquer_nome_e_pega_na_vespera(monkeypatch, turno):
    nome = "1004 - SEG/QUI/SAB - " + turno
    ontem, c = madrugada("2026-12-27T23:17:00", nome=nome)
    ontem[0]["Turno"] = turno
    assert dia_montado(monkeypatch, [linha(nome, Turno=turno)], controles=[c], ontem=ontem)["1004"]["sit"] == "EXECUTADO"


def test_peso_acompanha_a_coleta_da_madrugada(monkeypatch):
    g, c = madrugada("2026-12-29T01:06:00", nome="1004 - DIARIA - MATUTINO")
    g[0].update(Peso=5000, CodigoSetorRealizado=77)
    assert "peso" not in dia_montado(monkeypatch, g, controles={DIA: [c]})["1004"]
    assert dia_montado(monkeypatch, [*g, NOITE], controles={DIA: [c]})["1004"]["peso"] == 5000
    ontem, c = madrugada("2026-12-28T01:06:00", nome="1004 - DIARIA - MATUTINO")
    ontem[0].update(Peso=5000, CodigoSetorRealizado=77)
    m = linha("1004 - DIARIA - MATUTINO", Turno="MATUTINO")
    d = dia_montado(monkeypatch, [m], controles=[c], ontem=ontem, inteiro=True)
    assert d["S"][0]["peso"] == 5000 and d["ph"] == coletor.assinatura(coletor.pesos_grade(ontem))   # a conferência do peso acha o mesmo, e não regrava
    assert "peso" not in dia_montado(monkeypatch, [m, NOITE], controles=[c], ontem=ontem)["1004"]


@pytest.mark.parametrize("inicio", ["2026-12-28T23:17:00", "2026-12-29T01:06:00"])
@pytest.mark.parametrize("outra", [[], [linha("1004 - DIARIA", Turno="MATUTINO")], [linha("2001 - DIARIA - DIURNO", cod=2, Turno="MANHA")]])
def test_turno_que_a_linha_da_coleta_nao_traz(monkeypatch, inicio, outra):
    """O turno pode vir em outra linha do setor, ou do jeito que a cidade chama o diurno: a véspera e o dia seguinte decidem igual."""
    nome = "1004 - DIARIA - DIURNO" if outra and outra[0]["Turno"] == "MANHA" else "1004 - DIARIA" if outra else "1004 - DIARIA - MANHA"
    g, c = madrugada(inicio, nome=nome)
    g[0].update(Turno="", Peso=5000, CodigoSetorRealizado=77)
    prog = [linha(nome, Turno=outra[0]["Turno"] if outra else "")] + [x for x in outra if x["CodigoSetor"] != 1]
    vespera = dia_montado(monkeypatch, [*g, *outra], controles={DIA: [c]}, amanha=prog, aneis=DOIS)["1004"]
    assert (vespera["sit"], "peso" in vespera) != ("EXECUTADO", True) and not vespera.get("gps") and "peso" not in vespera
    ini = (dt.datetime.fromisoformat(inicio) - dt.timedelta(days=1)).isoformat()
    ontem, c = madrugada(ini, nome=nome)
    ontem[0].update(Turno="", Peso=5000, CodigoSetorRealizado=77)
    o = dia_montado(monkeypatch, prog, controles=[c], ontem=[*ontem, *outra], aneis=DOIS)["1004"]
    assert o["gps"] and o["peso"] == 5000


def test_apoio_nao_traz_de_volta_a_coleta_da_manha_seguinte(monkeypatch):
    nome = "1004 - DIARIA - MATUTINO"
    g, seguinte = madrugada("2026-12-29T01:06:00", pct=100, nome=nome)
    seguinte = dict(seguinte, Veiculo={"Identificador": "AN-07"}, CodigoVeiculo=10)
    c = controle([tv.ponto(i * 10, LA + i * .00025, LO) for i in range(25)], "2026-12-28T09:00:00")
    o = dia_montado(monkeypatch, g, controles={DIA: [c, seguinte]}, passagens=hist(130, desde=1026), quem="AN-07")["1004"]
    assert o["vp"] == o["pgps"] < 60


def test_apontamentos_acompanham_a_coleta(monkeypatch):
    pedidos = []
    monkeypatch.setattr(coletor, "apontamentos", lambda s, L, *a, **k: pedidos.append(sorted(x["CodigoSetorRealizado"] for x in L if x.get("CodigoSetorRealizado"))) or {})
    nome = "1004 - DIARIA - MATUTINO"
    g, c = madrugada("2026-12-29T01:06:00", nome=nome)
    g[0]["CodigoSetorRealizado"] = 77
    ontem, c2 = madrugada("2026-12-28T01:06:00", nome=nome)
    ontem[0]["CodigoSetorRealizado"] = 66
    dia_montado(monkeypatch, [*g, linha("2004 - DIARIA - DIURNO", cod=2, sit="EXECUTADO", CodigoSetorRealizado=88)], controles={DIA: [c], "2026-12-27": [c2]}, ontem=ontem, aneis=DOIS)
    assert pedidos == [[66, 88]]


@pytest.mark.parametrize("inicio, turno, passa", [("29/12 04:30", "MATUTINO", True), ("29/12 04:30", "DIURNO", True), ("29/12 04:30", "NOTURNO", False), ("29/12 02:30", "MATUTINO", False)])
def test_peso_da_coleta_comecada_depois_das_quatro_em_cidade_com_noite(monkeypatch, inicio, turno, passa):
    """A coleta vai para o dia seguinte pela hora, em qualquer cidade: o peso vai junto."""
    monkeypatch.setattr(coletor, "CID", dict(coletor.CIDADES["anapolis"], slug="anapolis"))
    nome = "1004 - DIARIA - " + turno
    y = linha(nome, Turno=turno, Peso=5000, CodigoSetorRealizado=77, DisplayDataInicioAtividade=inicio)
    outro = [linha(nome, Turno=turno), NOITE]
    peso = lambda L: sum(p["kg"] for p in coletor.pesos_grade(L).values())
    assert peso(coletor.linhas_da_coleta(DIA, [], [y, NOITE], outro)) == (0 if passa else 5000)
    assert peso(coletor.linhas_da_coleta("2026-12-29", [y, NOITE], outro, [])) == (5000 if passa else 0)


@pytest.mark.parametrize("falha, at, cai", [(coletor.requests.Timeout, "12:00", True), (coletor.requests.Timeout, "final", True), (SystemExit, "final", True), (SystemExit, "12:00", False)])
def test_grade_da_vespera_fora_do_ar(monkeypatch, falha, at, cai):
    """Ao vivo fica a última coleta boa; no fechamento, tenta de novo: a coleta que a véspera guardou não pode sumir dos dois dias."""
    real, pedidos = coletor.pegar_json, []

    def pegar(s, u, **k):
        if u == coletor.GRID.format(d="2026-12-27"):
            pedidos.append(u)
            raise falha("fora do ar")
        return real(s, u, **k)
    monkeypatch.setattr(coletor, "pegar_json", pegar)
    if cai:
        with pytest.raises(falha):
            dia_montado(monkeypatch, [linha()], at=at)
    else:
        assert "1004" in dia_montado(monkeypatch, [linha()], at=at)
    assert len(pedidos) == 1
