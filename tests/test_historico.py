"""O histórico guardado não pode encolher sozinho: nem no índice, nem nos arquivos publicados."""
import json
import os
import subprocess
import sys
import types

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "coletor"))
try:
    import fcntl  # noqa: F401
except ImportError:   # Windows: a trava de arquivo só existe no Linux, onde a coleta roda
    sys.modules["fcntl"] = types.SimpleNamespace(flock=lambda *a: None, LOCK_EX=2)
import coletor  # noqa: E402

DIA = "2026-12-24"
DIAS = ["2026-12-%02d" % n for n in range(1, 24)]


class Resposta:
    def __init__(self, status, corpo):
        self.status_code, self.corpo, self.ok = status, corpo, 200 <= status < 300

    def json(self):
        if isinstance(self.corpo, str):
            return json.loads(self.corpo)
        return json.loads(json.dumps(self.corpo))

    def raise_for_status(self):
        if not self.ok:
            raise coletor.requests.HTTPError("HTTP %d" % self.status_code, response=self)


def marca(**mais):
    """Dia fechado, da versão atual e já com os apontamentos: ninguém precisa mexer nele."""
    return dict({"s": "final", "m": 98, "n": 1, "i": 0, "v": 99, "rt": 1000, "ap": coletor.AP_V, "mx": coletor.MX_V, "ps": "x", "k": 2, "cf": getattr(coletor, "CF_V", 1)}, **mais)


def pasta(slug):
    return coletor.CIDADES[slug].get("raiz", "c/%s/" % slug) + "hist/"


def sem_rede(url, **k):
    raise coletor.requests.ConnectionError("os testes não usam a rede: " + url)


@pytest.fixture
def area(tmp_path, monkeypatch):
    """Uma máquina nova: nada em docs/ e, em cache/, só a decisão da senha."""
    cache = tmp_path / "coletor" / "cache"
    monkeypatch.setattr(coletor, "AQUI", str(tmp_path / "coletor"))
    monkeypatch.setattr(coletor, "CACHE", str(cache))
    for nome, arq in (("REFAZ_ARQ", "refazer.json"), ("COLETANDO", "coletando.json"), ("ACORDAR", "acordar_fundo.json"),
                      ("CONFERE_MARCA", "conferencia.json")):
        monkeypatch.setattr(coletor, nome, str(cache / arq))
    monkeypatch.setenv("SENHA_SITE", "senha-de-teste-do-site")
    monkeypatch.delenv("SENHA_SITE_ANTIGA", raising=False)
    for v in ("SUPABASE_URL", "TOKEN_COLETOR"):
        monkeypatch.delenv(v, raising=False)
    for nome in ("_CHAVES", "_CONCL", "_RODADA", "_TRAVAS"):
        monkeypatch.setattr(coletor, nome, {})
    for nome, valor in (("_FORA", {}), ("FUNDO", [False]), ("PARALELO", [coletor.PARALELO[0]])):   # o que um processo novo não herda
        monkeypatch.setattr(coletor, nome, valor)
    monkeypatch.setattr(coletor.requests, "get", sem_rede)
    monkeypatch.setattr(coletor, "VOLTA_REPO", str(tmp_path / "sem-rede"))
    cache.mkdir(parents=True)
    (cache / "decisao.json").write_text('{"s": "nova"}')   # a primeira coleta da execução já decidiu a senha
    return tmp_path


@pytest.fixture
def esperas(monkeypatch):
    feitas = []
    monkeypatch.setattr(coletor.time, "sleep", feitas.append)
    return feitas


@pytest.fixture
def publicado(monkeypatch):
    """O que está no ramo dados: {caminho: conteúdo, ou lista de respostas que saem uma por vez}. O que não está, é 404."""
    arqs = {pasta(slug) + "index.json": {"dias": {d: marca() for d in DIAS}} for slug in coletor.CIDADES}

    def get(url, timeout=None, **k):
        v = arqs.get(url.split("/dados/", 1)[1].split("?")[0])
        if isinstance(v, list):
            v = v.pop(0) if len(v) > 1 else v[0]
        if isinstance(v, Exception):
            raise v
        if isinstance(v, Resposta):
            return v
        return Resposta(404, "404: Not Found") if v is None else Resposta(200, v)
    monkeypatch.setattr(coletor.requests, "get", get)
    return arqs


def local(area, slug):
    return area / "docs" / pasta(slug) / "index.json"


def dias_locais(area, slug):
    return json.loads(local(area, slug).read_text())["dias"]


def dia_montado(s, d, cad, at):
    return {"dia": d, "ap": coletor.AP_V, "S": [{"s": "1001", "sit": "FINALIZADO", "pct": 97}]}, []


# ------------------------------------------------ a falha de 24/12: processo de fundo antes da primeira coleta
def test_fundo_em_maquina_nova_mantem_os_outros_dias_no_indice(area, publicado, monkeypatch):
    publicado[pasta("anapolis") + "index.json"]["dias"]["2026-12-05"] = marca(rf=1)
    monkeypatch.setattr(coletor, "entrar", lambda: None)
    monkeypatch.setattr(coletor, "conferir_tudo", lambda *a: 0)
    monkeypatch.setattr(coletor, "montar", dia_montado)
    coletor.main_refazer()
    dias = dias_locais(area, "anapolis")
    assert sorted(dias) == DIAS
    assert dias["2026-12-05"]["m"] == 97 and "rf" not in dias["2026-12-05"]   # o dia marcado foi refeito


def test_pedidos_ja_atendidos_continuam_no_indice(area, publicado):
    coletor.usar_cidade("anapolis")
    publicado[pasta("anapolis") + "index.json"]["manual"] = ["pedido-1"]
    idx = coletor.indice_hist()
    coletor.salvar_indice(idx, DIA, meus={"2026-12-05"})
    assert json.loads(local(area, "anapolis").read_text())["manual"] == ["pedido-1"]


def test_fundo_troca_so_os_dias_dele_quando_ja_existe_indice_no_disco(area, publicado):
    coletor.usar_cidade("anapolis")
    velho = coletor.indice_hist()                      # o processo de fundo leu antes
    coleta = coletor.indice_hist()
    coleta["dias"][DIA] = marca(s="parcial", m=40)     # a coleta gravou o dia de hoje enquanto isso
    coletor.salvar_indice(coleta, DIA)
    velho["dias"]["2026-12-05"] = marca(m=77, rt=2000)
    coletor.salvar_indice(velho, DIA, meus={"2026-12-05"})
    dias = dias_locais(area, "anapolis")
    assert dias[DIA]["m"] == 40 and dias["2026-12-05"]["m"] == 77 and len(dias) == len(DIAS) + 1


# ------------------------------------------------ índice publicado que não abre não é histórico vazio
@pytest.mark.parametrize("falha", [Resposta(429, "muitos pedidos"), Resposta(503, "fora do ar"), Resposta(200, "<html>"),
                                   coletor.requests.ConnectionError("rede")])
def test_leitura_que_falha_uma_vez_tenta_de_novo(area, publicado, esperas, falha):
    coletor.usar_cidade("jatai")
    caminho = pasta("jatai") + "index.json"
    publicado[caminho] = [falha, publicado[caminho]]
    assert sorted(coletor.indice_hist()["dias"]) == DIAS
    assert esperas and sum(esperas) <= 15


def test_leitura_que_nao_volta_para_a_cidade_em_vez_de_zerar(area, publicado, esperas):
    coletor.usar_cidade("jatai")
    publicado[pasta("jatai") + "index.json"] = Resposta(503, "fora do ar")
    with pytest.raises(RuntimeError):
        coletor.indice_hist()


def test_cidade_nova_ainda_sem_historico_comeca_vazia(area, publicado, esperas):
    coletor.usar_cidade("jatai")
    del publicado[pasta("jatai") + "index.json"]
    assert coletor.indice_hist() == {"dias": {}}


def test_cidade_ja_publicada_nao_recomeca_quando_o_github_diz_que_o_indice_nao_existe(area, publicado, esperas):
    """Três "não existe" seguidos já valeram como cidade nova, e a lista de dias dela recomeçava do zero."""
    coletor.usar_cidade("jatai")
    del publicado[pasta("jatai") + "index.json"]
    publicado["c/jatai/dados.enc.json"] = {"v": 1}
    with pytest.raises(RuntimeError):
        coletor.indice_hist()


@pytest.mark.parametrize("slug", ["trindade", "jatai", "luziania"])
def test_ramo_dados_inteiro_fora_do_ar_nao_zera_cidade_nenhuma(area, publicado, esperas, slug):
    publicado.clear()
    coletor.usar_cidade(slug)
    with pytest.raises(RuntimeError):
        coletor.indice_hist()


def test_trindade_nunca_e_cidade_nova(area, publicado, esperas):
    coletor.usar_cidade("trindade")
    publicado["hist/index.json"] = [Resposta(404, "")] * 3 + [{"dias": {DIA: marca()}}]
    with pytest.raises(RuntimeError):
        coletor.indice_hist()


def test_hoje_sem_o_indice_nao_grava_indice_nenhum(area, publicado, esperas, monkeypatch):
    coletor.usar_cidade("jatai")
    publicado[pasta("jatai") + "index.json"] = Resposta(503, "fora do ar")
    monkeypatch.setattr(coletor, "montar", dia_montado)
    monkeypatch.setattr(coletor, "conferir_rotas", lambda dia: 0)
    agora = coletor.dt.datetime(2026, 12, 24, 9, 0, tzinfo=coletor.TZ)
    with pytest.raises(RuntimeError):
        coletor.hoje_cidade(None, DIA, agora)
    assert not local(area, "jatai").exists()


def test_indice_de_uma_cidade_fora_do_ar_nao_derruba_a_coleta(area, publicado, monkeypatch, capsys):
    vistas = []

    def indice():
        vistas.append(coletor.CID["slug"])
        if coletor.CID["slug"] == "jandira":
            raise RuntimeError("fora do ar")
        return {"dias": {}}
    for nome in ("pedidos_manuais", "regravar_bases", "recriptografar", "atualizar_pesos", "refazer_medias", "atualizar_conclusao", "conferir_regravacao",
                 "alertas", "hoje_cidade", "trazer_dias_antigos"):
        monkeypatch.setattr(coletor, nome, lambda *a, **k: None)
    monkeypatch.setattr(coletor, "entrar", lambda: None)
    monkeypatch.setattr(coletor, "indice_hist", indice)
    monkeypatch.setattr(coletor, "proximo_dia_antigo", lambda idx, dia, feitos: None)
    monkeypatch.setattr(coletor, "_T0", coletor.time.time())
    coletor.main()
    assert set(vistas) == set(coletor.CIDADES)
    assert "tempo total" in capsys.readouterr().out


# ------------------------------------------------ usados pelos testes dos dias antigos
def git(pasta_git, *a):
    r = subprocess.run(("git", "-C", str(pasta_git), "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false") + a,
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()


def arquivo(area, slug, d):
    return local(area, slug).parent / (d + ".enc.json")


# ------------------------------------------------ a regra do percentual (checagem com o rastreio) nos dias antigos
SETORES = ("1001", "1002", "1003", "1004")


def refaz(monkeypatch, monta=None, vezes=1):
    """Roda o processo de fundo; devolve os dias que ele montou, na ordem."""
    feitos = []

    def montar(s, d, cad, at):
        feitos.append((coletor.CID["slug"], d))
        return (monta or dia_montado)(s, d, cad, at)
    monkeypatch.setattr(coletor, "entrar", lambda: None)
    monkeypatch.setattr(coletor, "conferir_tudo", lambda *a: 0)
    monkeypatch.setattr(coletor, "montar", montar)
    monkeypatch.setattr(coletor, "cad_cidade", dict)
    for _ in range(vezes):
        coletor.main_refazer()
    return feitos


def com_rastreio(d, *pcts, gps=True):
    return {"dia": d, "ap": coletor.AP_V, "S": [dict({"s": s, "sit": "EXECUTADO", "pct": p}, **({"pgps": p} if gps else {})) for s, p in zip(SETORES, pcts)]}


def guardado(publicado, slug, d, dados, **mais):
    """Um dia fechado pela regra antiga, com o arquivo dele publicado."""
    coletor.usar_cidade(slug)
    idx = {"dias": {}}
    coletor.guardar_dia(dados, "final", idx)
    arq = os.path.join(coletor.HIST, d + ".enc.json")
    publicado[pasta(slug) + d + ".enc.json"] = json.load(open(arq))
    os.remove(arq)
    v = dict(idx["dias"][d], v=99, rt=1000)
    v.pop("cf", None)
    v.update(mais)
    publicado[pasta(slug) + "index.json"]["dias"][d] = v


def test_a_checagem_vale_para_todo_o_historico_do_site():
    assert coletor.DUPLA_DESDE <= "2026-06-16"


def test_dia_montado_leva_a_marca_da_regra(area):
    coletor.usar_cidade("jatai")
    idx = {"dias": {}}
    coletor.guardar_dia(com_rastreio("2026-12-05", 97), "final", idx)
    coletor.guardar_dia({"dia": "2026-12-06", "S": []}, "final", idx)
    assert [idx["dias"][d]["cf"] for d in ("2026-12-05", "2026-12-06")] == [coletor.CF_V] * 2


def test_dias_da_regra_antiga_sao_refeitos_do_mais_novo_para_o_mais_antigo(area, publicado, monkeypatch):
    dias = publicado[pasta("anapolis") + "index.json"]["dias"]
    for d in ("2026-12-02", "2026-12-23", "2026-12-20"):
        dias[d].pop("cf")
    dias["2026-12-04"] = marca(rf=1)
    dias["2026-12-22"].pop("cf")
    dias["2026-12-22"]["s"] = "parcial"   # ainda aberto: quem fecha é a coleta
    assert refaz(monkeypatch) == [("anapolis", "2026-12-%02d" % n) for n in (4, 23, 20, 2)]
    d = dias_locais(area, "anapolis")
    assert d["2026-12-02"]["cf"] == coletor.CF_V and d["2026-12-02"]["m"] == 97 and "cf" not in d["2026-12-22"]
    assert refaz(monkeypatch) == []


def passa_o_tempo(monkeypatch, horas):
    agora = coletor.time.time() + horas * 3600
    monkeypatch.setattr(coletor.time, "time", lambda: agora)


def anapolis(area, d="2026-12-02"):
    return dias_locais(area, "anapolis")[d]


@pytest.mark.parametrize("volta", [dict(gps=False), dict(so=1), dict(so=0)])
def test_dia_que_a_inlog_nao_devolve_inteiro_fica_como_estava(area, publicado, monkeypatch, volta):
    """Sem o rastreio, com menos da metade dos setores ou vazio: o dia guardado vale mais. Três rodadas, uma a cada 6 h, e ele fica
    na regra antiga."""
    guardado(publicado, "anapolis", "2026-12-02", com_rastreio("2026-12-02", 98, 97, 96, 95))
    monta = lambda s, d, *a: (com_rastreio(d, *(98, 97, 96, 95)[:volta.get("so", 4)], gps=volta.get("gps", True)), [])
    n = [len(refaz(monkeypatch, monta, vezes=4))]
    assert "cx" not in anapolis(area)
    for _ in range(3):
        passa_o_tempo(monkeypatch, 7)
        n.append(len(refaz(monkeypatch, monta, vezes=4)))
    v = anapolis(area)
    assert n == [3, 1, 1, 0] and (v["m"], v["n"], v["rt"], v["cx"], v["cf"]) == (96, 4, 1000, 1, coletor.CF_V)
    assert not (area / "docs" / pasta("anapolis") / "2026-12-02.enc.json").exists()


def test_pane_passageira_da_inlog_nao_prende_o_dia_na_regra_antiga(area, publicado, monkeypatch):
    guardado(publicado, "anapolis", "2026-12-02", com_rastreio("2026-12-02", 98, 97, 96, 95), rf=1)
    refaz(monkeypatch, lambda s, d, *a: ({"dia": d, "S": []}, []), vezes=5)
    assert anapolis(area)["m"] == 96 and "rf" not in anapolis(area)
    passa_o_tempo(monkeypatch, 7)
    refaz(monkeypatch, lambda s, d, *a: (com_rastreio(d, 90, 90, 90, 90), []))
    assert (anapolis(area)["m"], anapolis(area)["cf"]) == (90, coletor.CF_V)


@pytest.mark.parametrize("falha", [Resposta(503, "fora do ar"), coletor.requests.ConnectionError("rede"), coletor.requests.Timeout("demorou")])
def test_sem_abrir_o_dia_guardado_por_causa_da_rede_nao_troca(area, publicado, monkeypatch, falha):
    guardado(publicado, "anapolis", "2026-12-02", com_rastreio("2026-12-02", 98, 97, 96, 95))
    publicado[pasta("anapolis") + "2026-12-02.enc.json"] = falha
    refaz(monkeypatch, lambda s, d, *a: (com_rastreio(d, 98, 97, 96, 95, gps=False), []))
    v = anapolis(area)
    assert (v["rt"], v["t"]) == (1000, 1) and "cf" not in v


@pytest.mark.parametrize("arquivo", [None, "<html>", {"v": 1}])
@pytest.mark.parametrize("n, troca", [(3, False), (4, True)])
def test_arquivo_guardado_que_nao_existe_ou_nao_abre_compara_a_quantidade(area, publicado, monkeypatch, arquivo, n, troca):
    guardado(publicado, "anapolis", "2026-12-02", com_rastreio("2026-12-02", 98, 97, 96, 95))
    publicado[pasta("anapolis") + "index.json"]["dias"]["2026-12-02"].update(n=5, nf=3)
    publicado[pasta("anapolis") + "2026-12-02.enc.json"] = arquivo if arquivo is None else Resposta(200, arquivo)
    refaz(monkeypatch, lambda s, d, *a: (com_rastreio(d, *(98, 97, 96, 95)[:n]), []))
    assert ("cf" in anapolis(area)) == troca


def test_setores_que_nem_sairam_nao_contam_como_perda(area, publicado, monkeypatch):
    velho = com_rastreio("2026-12-02", 98, 0, 0, 0)
    for x in velho["S"][1:]:
        x["sit"] = "AGUARDANDO"
    velho["S"][0]["gps"] = [["AN-01", "08:00", "09:00", "", ""]]
    guardado(publicado, "anapolis", "2026-12-02", velho)
    refaz(monkeypatch, lambda s, d, *a: (com_rastreio(d, 90), []))
    assert anapolis(area)["m"] == 90


def test_domingo_que_so_tinha_a_manha_de_segunda_fica_vazio(area, publicado, monkeypatch):
    guardado(publicado, "anapolis", "2026-12-20", com_rastreio("2026-12-20", 98, 97))
    guardado(publicado, "anapolis", "2026-12-13", com_rastreio("2026-12-13", 98, 97))
    refaz(monkeypatch, lambda s, d, *a: ({"dia": d, "S": [], "sg": ["1001", "1002"][:2 if d == "2026-12-20" else 1]}, []))
    assert anapolis(area, "2026-12-20")["s"] == "vazio" and anapolis(area, "2026-12-13")["s"] == "final"


def test_lista_dos_que_passaram_nao_vai_para_o_arquivo(area):
    coletor.usar_cidade("anapolis")
    coletor.guardar_dia(dict(com_rastreio("2026-12-02", 98), sg=["1002"]), "final", {"dias": {}})
    assert "sg" not in coletor.abrir_dia("2026-12-02")


@pytest.mark.parametrize("pcts", [(), (97,)])
def test_dia_vazio_refeito_com_consulta_sem_resposta_tenta_de_novo(area, publicado, monkeypatch, pcts):
    publicado[pasta("anapolis") + "index.json"]["dias"]["2026-12-20"] = {"s": "vazio", "v": 99, "rt": 1000}

    def monta(s, d, *a):
        coletor._CONS["f"] += 2
        return com_rastreio(d, *pcts), []
    refaz(monkeypatch, monta)
    v = anapolis(area, "2026-12-20")
    assert (v["s"], v["t"]) == ("vazio", 1) and "cf" not in v


def test_dia_marcado_sai_antes_da_fila_da_regra_em_todas_as_cidades(area, publicado, monkeypatch):
    ultima = list(coletor.CIDADES)[-1]
    for slug in coletor.CIDADES:
        for v in publicado[pasta(slug) + "index.json"]["dias"].values():
            v.pop("cf")
    publicado[pasta(ultima) + "index.json"]["dias"]["2026-12-05"]["rf"] = 1
    f = refaz(monkeypatch)
    assert f[0] == (ultima, "2026-12-05") and len(f) == len(set(f)) == 23 * len(coletor.CIDADES)


def test_nenhuma_cidade_passa_muito_a_frente(area, publicado, monkeypatch):
    """Cada execução recomeça na primeira cidade: com 20 min que não chegam às últimas, elas só andariam depois das outras."""
    for slug in coletor.CIDADES:
        for v in publicado[pasta(slug) + "index.json"]["dias"].values():
            v.pop("cf")
    relogio = [1e9]
    monkeypatch.setattr(coletor.time, "time", lambda: relogio[0])

    def monta(s, d, *a):
        relogio[0] += 200   # seis dias por execução
        return dia_montado(s, d, *a)
    f = refaz(monkeypatch, monta, vezes=20)
    ate = {slug: min(d for c, d in f if c == slug) for slug in coletor.CIDADES}
    assert max(ate.values()) <= "2026-12-19", ate


def test_grade_recusada_nao_volta_para_a_fila_enquanto_for_a_mesma(area, publicado, monkeypatch):
    guardado(publicado, "anapolis", "2026-12-02", com_rastreio("2026-12-02", 98, 97, 96, 95), rf=1)
    lin = [{"MacroSetor": "ANAPOLIS - DOMICILIAR", "Setor": "1001 - TESTE", "PorcentagemRound": 98}]

    def monta(s, d, *a):
        coletor._RESP[coletor.GRID.format(d=d)] = {"Data": {"Data": lin}}
        return com_rastreio(d, 98), []
    for rodada in range(3):
        assert anapolis(area).get("ps") != coletor.assin_pct(lin) if rodada else True   # a INLOG podia só estar fora do ar
        refaz(monkeypatch, monta, vezes=3)
        passa_o_tempo(monkeypatch, 7)
    coletor.usar_cidade("anapolis")
    assert anapolis(area)["ps"] == coletor.assin_pct(lin)


def test_setor_que_passou_para_o_dia_seguinte_nao_impede_de_refazer(area, publicado, monkeypatch):
    guardado(publicado, "anapolis", "2026-12-02", com_rastreio("2026-12-02", 98, 97, 96, 95))
    refaz(monkeypatch, lambda s, d, *a: (com_rastreio(d, 90, 80, 70), []))
    v = dias_locais(area, "anapolis")["2026-12-02"]
    assert (v["n"], v["m"], v["cf"]) == (3, 80, coletor.CF_V) and "cx" not in v


def test_dia_da_regra_antiga_que_falha_espera_e_volta_para_a_fila(area, publicado, monkeypatch):
    """INLOG fora do ar por um tempo não pode deixar o dia na regra antiga para sempre."""
    def fora(*a):
        raise RuntimeError("a INLOG não respondeu")
    publicado[pasta("anapolis") + "index.json"]["dias"]["2026-12-02"].pop("cf")
    assert len(refaz(monkeypatch, fora, vezes=7)) == 5
    v = dias_locais(area, "anapolis")["2026-12-02"]
    assert v["m"] == 98 and "cf" not in v
    agora = coletor.time.time()
    monkeypatch.setattr(coletor.time, "time", lambda: agora + 7 * 3600)
    assert refaz(monkeypatch) == [("anapolis", "2026-12-02")]
    assert dias_locais(area, "anapolis")["2026-12-02"]["cf"] == coletor.CF_V


def test_coleta_nao_apaga_a_marca_que_o_fundo_pos(area, publicado):
    coletor.usar_cidade("anapolis")
    publicado[pasta("anapolis") + "index.json"]["dias"]["2026-12-02"].pop("cf")
    coleta, fundo = coletor.indice_hist(), coletor.indice_hist()
    coletor.salvar_indice(coleta, DIA)
    fundo["dias"]["2026-12-02"].update(cf=coletor.CF_V, cx=1)
    coletor.salvar_indice(fundo, DIA, meus={"2026-12-02"})
    coletor.salvar_indice(coleta, DIA)
    v = dias_locais(area, "anapolis")["2026-12-02"]
    assert (v["cf"], v["cx"]) == (coletor.CF_V, 1)


def test_fundo_guarda_as_grades_antigas_longe_das_da_coleta(area, monkeypatch):
    """Os dois usavam o mesmo arquivo: cada dia antigo refeito fazia a coleta ao vivo baixar as duas semanas de novo."""
    pedidos = []
    monkeypatch.setattr(coletor, "buscar_varios", lambda *a, **k: None)
    monkeypatch.setattr(coletor, "pegar_json", lambda s, u: pedidos.append(u) or {"Data": {"Data": [{"MacroSetor": "JATAI - DOMICILIAR"}]}})
    monkeypatch.setattr(coletor, "CATALOGO", {})
    coletor.usar_cidade("jatai")
    coletor.frota_recente(None, DIA)
    monkeypatch.setattr(coletor, "FUNDO", [True])
    coletor.frota_recente(None, "2026-09-10")
    coletor.frota_recente(None, "2026-09-09")
    assert len(pedidos) == 13 + 13 + 1
    monkeypatch.setattr(coletor, "FUNDO", [False])
    coletor.frota_recente(None, DIA)
    assert len(pedidos) == 27


def test_grade_que_veio_vazia_e_pedida_de_novo(area, monkeypatch):
    grade = []
    monkeypatch.setattr(coletor, "buscar_varios", lambda *a, **k: None)
    monkeypatch.setattr(coletor, "pegar_json", lambda s, u: {"Data": {"Data": list(grade)}})
    monkeypatch.setattr(coletor, "CATALOGO", {})
    coletor.usar_cidade("jatai")
    assert coletor.frota_recente(None, DIA) == set()
    grade.append({"MacroSetor": "JATAI - DOMICILIAR", "Setor": "1001 - TESTE", "CodigoSetor": 1, "Veiculo": "JT-01"})
    assert coletor.frota_recente(None, DIA) == {"JT01"}


def test_balanca_que_comecou_depois_nao_vale_para_o_dia_antigo(area):
    idx = {"dias": {"2026-12-10": {"s": "final", "p": 5000}, "2026-05-30": {"s": "final", "p": 0}}}
    assert not coletor.cidade_pesa(idx, "2026-06-20") and coletor.cidade_pesa(idx, "2026-12-20")


def test_coleta_nao_desfaz_o_dia_vazio_que_o_fundo_encheu(area, publicado):
    coletor.usar_cidade("anapolis")
    publicado[pasta("anapolis") + "index.json"]["dias"]["2026-12-02"] = {"s": "vazio", "v": 99, "e": "x", "re": 1}
    coleta, fundo = coletor.indice_hist(), coletor.indice_hist()
    coletor.salvar_indice(coleta, DIA)
    fundo["dias"]["2026-12-02"] = marca(rt=2000, m=77)
    coletor.salvar_indice(fundo, DIA, meus={"2026-12-02"})
    coletor.salvar_indice(coleta, DIA)
    assert (anapolis(area)["s"], anapolis(area)["m"]) == ("final", 77)


def test_coleta_nao_desfaz_a_espera_do_dia_que_o_fundo_largou(area, publicado):
    coletor.usar_cidade("anapolis")
    publicado[pasta("anapolis") + "index.json"]["dias"]["2026-12-02"].update(t=4, rf=1)
    coleta, fundo = coletor.indice_hist(), coletor.indice_hist()
    coletor.salvar_indice(coleta, DIA)
    v = fundo["dias"]["2026-12-02"]
    v.update(t=0, tf=5000, tr=1)
    v.pop("rf")
    coletor.salvar_indice(fundo, DIA, meus={"2026-12-02"})
    coletor.salvar_indice(coleta, DIA)
    v = anapolis(area)
    assert (v["t"], v["tf"], v["tr"], v["m"]) == (0, 5000, 1, 98) and "rf" not in v


def pesos_trindade(monkeypatch, grades, presas=()):
    """atualizar_pesos com estas grades ({dia: linhas}); devolve os pedidos feitos à INLOG."""
    pedidos = []

    def pegar(s, u):
        d = u[-10:]
        pedidos.append(d)
        if d in presas:
            raise coletor.requests.Timeout("demorou")
        return {"Data": {"Data": [dict(x) for x in grades.get(d, [])]}}
    monkeypatch.setattr(coletor, "buscar_varios", lambda *a, **k: None)
    monkeypatch.setattr(coletor, "pegar_json", pegar)
    monkeypatch.setattr(coletor, "pegar_lista", lambda *a, **k: [])
    monkeypatch.setattr(coletor, "pesagens", lambda *a, **k: {})
    coletor.atualizar_pesos(None, DIA)
    return pedidos


def test_peso_lancado_depois_entra_no_dia_da_coleta(area, publicado, monkeypatch):
    """Todas as macros do dia 22 foram abertas na véspera: a grade dele não tem nada, e o peso é dele assim mesmo."""
    ph = coletor.assinatura({})
    for d in ("2026-12-21", "2026-12-22"):
        guardado(publicado, "anapolis", d, com_rastreio(d, 98), cf=coletor.CF_V, ph=ph, p=0, pd=1)
    m = {"MacroSetor": "ANAPOLIS - DOMICILIAR", "Setor": "1001 - DIARIA - MATUTINO", "Turno": "MATUTINO", "CodigoSetor": 1, "Situacao": "AGUARDANDO"}
    feita = dict(m, Situacao="EXECUTADO", PorcentagemRound=98, CodigoSetorRealizado=7, Veiculo="AN-01", Peso=5000, DisplayDataInicioAtividade="22/12 01:06")
    grades = {"2026-12-21": [feita], "2026-12-22": [m]}
    pesos_trindade(monkeypatch, grades)
    assert (anapolis(area, "2026-12-21")["p"], anapolis(area, "2026-12-22")["p"]) == (0, 5000)
    rt = [anapolis(area, d) for d in ("2026-12-21", "2026-12-22")]
    pesos_trindade(monkeypatch, grades)
    assert rt == [anapolis(area, d) for d in ("2026-12-21", "2026-12-22")]


def test_grade_que_volta_so_com_a_programacao_nao_apaga_o_peso(area, publicado, monkeypatch):
    m = {"MacroSetor": "ANAPOLIS - DOMICILIAR", "Setor": "1001 - DIARIA - MATUTINO", "Turno": "MATUTINO", "CodigoSetor": 1, "Situacao": "AGUARDANDO"}
    m2 = dict(m, Setor="1002 - DIARIA - MATUTINO", CodigoSetor=2)
    da_vespera = dict(m, Situacao="EXECUTADO", PorcentagemRound=98, CodigoSetorRealizado=7, Veiculo="AN-01", Peso=5000, DisplayDataInicioAtividade="22/12 01:06")
    do_dia = dict(m2, Situacao="EXECUTADO", PorcentagemRound=97, CodigoSetorRealizado=8, Veiculo="AN-02", Peso=9000, DisplayDataInicioAtividade="22/12 07:00")
    guardado(publicado, "anapolis", "2026-12-22", com_rastreio("2026-12-22", 98, 97), cf=coletor.CF_V, ph="x", p=0, pd=1)
    for lin in ([m, do_dia], [m, m2], [m, do_dia]):
        pesos_trindade(monkeypatch, {"2026-12-21": [da_vespera], "2026-12-22": lin})
        assert anapolis(area, "2026-12-22")["p"] == 14000


@pytest.mark.parametrize("presa", ["2026-12-16", "2026-12-20"])
def test_grade_presa_nao_e_pedida_de_novo_em_cada_cidade(area, publicado, monkeypatch, presa):
    assert pesos_trindade(monkeypatch, {}, presas=[presa]).count(presa) == 1


def test_percentual_corrigido_na_inlog_ganha_tres_tentativas(area, publicado, monkeypatch):
    """O dia já tinha sido largado uma vez: a correção nova não pode se perder na primeira resposta incompleta."""
    guardado(publicado, "anapolis", "2026-12-22", com_rastreio("2026-12-22", 98, 97, 96, 95), cf=coletor.CF_V, cx=1, tv=5, tr=3, ps="outra", ph=coletor.assinatura({}), p=0, pd=1)
    lin = {"MacroSetor": "ANAPOLIS - DOMICILIAR", "Setor": "1001 - TESTE", "Situacao": "EXECUTADO", "PorcentagemRound": 99, "CodigoSetorRealizado": 7}
    pesos_trindade(monkeypatch, {"2026-12-22": [lin]})
    assert anapolis(area, "2026-12-22")["rf"] == 1
    refaz(monkeypatch, lambda s, d, *a: ({"dia": d, "S": []}, []))
    assert anapolis(area, "2026-12-22")["rf"] == 1
    refaz(monkeypatch, lambda s, d, *a: (com_rastreio(d, 99, 99, 99, 99), []))
    assert anapolis(area, "2026-12-22")["m"] == 99


def test_cidade_que_so_falha_nao_segura_as_outras(area, publicado, monkeypatch):
    for slug in coletor.CIDADES:
        for v in publicado[pasta(slug) + "index.json"]["dias"].values():
            v.pop("cf")

    relogio = [1e9]
    monkeypatch.setattr(coletor.time, "time", lambda: relogio[0])

    def monta(s, d, *a):
        relogio[0] += 100   # doze dias por execução
        if coletor.CID["slug"] == "jatai":
            raise RuntimeError("a INLOG não respondeu")
        return dia_montado(s, d, *a)
    execucoes = [sum(c != "jatai" for c, _ in refaz(monkeypatch, monta)) for _ in range(20)]
    assert min(execucoes) > 0, execucoes


def test_dia_vazio_com_um_setor_que_passou_nao_apaga_os_outros(area, publicado):
    """A mesma pergunta que o fechamento ao vivo faz antes de aceitar o dia vazio."""
    guardado(publicado, "anapolis", "2026-12-22", com_rastreio("2026-12-22", 98, 97, 96))
    coletor.usar_cidade("anapolis")
    ant = coletor.indice_hist()["dias"]["2026-12-22"]
    assert coletor.encolheu([], "2026-12-22", ant, ["1099"]) and coletor.encolheu([], "2026-12-22", ant)
    assert not coletor.encolheu([], "2026-12-22", ant, ["1001", "1002", "1003"])
