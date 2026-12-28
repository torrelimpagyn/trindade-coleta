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
            raise coletor.requests.HTTPError("HTTP %d" % self.status_code)


def marca(**mais):
    """Dia fechado, da versão atual e já com os apontamentos: ninguém precisa mexer nele."""
    return dict({"s": "final", "m": 98, "n": 10, "i": 0, "v": 99, "rt": 1000, "ap": coletor.AP_V, "mx": coletor.MX_V, "ps": "x", "k": 2}, **mais)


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
