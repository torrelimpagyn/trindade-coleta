"""Os dias que saíram do histórico em 20/12 (antes de 21/10; em Trindade, antes de 22/08) voltam da publicação de 18/12."""
import json

import pytest
from test_historico import DIA, DIAS, Resposta, area, arquivo, coletor, dias_locais, esperas, git, local, marca, pasta, publicado  # noqa: F401

ANTIGOS = ["2026-10-%02d" % n for n in range(1, 6)]   # 04/10 é um dia sem coleta, que não tem arquivo
NOVOS = ["2026-12-%02d" % n for n in range(10, 24)]
DESISTIU = {"s": "vazio", "v": 99, "e": "1", "re": 1}         # a INLOG falhou três vezes nesse dia
SEM_COLETA = {"s": "vazio", "v": 99, "ps": "y", "rt": 5000}   # a INLOG respondeu: não houve coleta
ANTIGA = "senha-antiga-de-teste"


def velho(**mais):
    """Marca de um dia como era em 18/12: versão 8, sem as marcas de hoje."""
    return dict({"s": "final", "m": 80, "n": 9, "i": 2, "v": 8, "mx": 2}, **mais)


@pytest.fixture(scope="module")
def github18(tmp_path_factory):
    """A publicação das 04h06 de 18/12. O dia 18 tinha acabado de começar: em aberto, ainda sem nenhuma rota."""
    base = tmp_path_factory.mktemp("dezoito")
    rep = base / "github"
    dias = {d: velho() for d in ANTIGOS + ["2026-12-11", "2026-12-12", "2026-12-13"]}
    dias.update({"2026-10-04": {"s": "vazio", "v": 8}, "2026-12-18": velho(s="parcial", m=None, n=0)})
    for slug in coletor.CIDADES:
        hist = rep / pasta(slug)
        hist.mkdir(parents=True)
        (hist / "index.json").write_text(json.dumps({"dias": dias, "manual": ["pedido-velho"]}))
        for d in dias:
            if d != "2026-10-04":
                (hist / (d + ".enc.json")).write_text('{"de": "%s %s, 18/12"}' % (slug, d))
    with pytest.MonkeyPatch.context() as m:   # um arquivo de verdade, com a senha geral antiga: é assim que eles estão
        m.setenv("SENHA_SITE", ANTIGA)
        coletor.criptografar(b'{"dia": "2026-10-01", "S": []}', str(rep / pasta("jatai") / "2026-10-01.enc.json"), True, senha=ANTIGA, it=600000)
    git(base, "init", "-q", "github")
    git(rep, "add", ".")
    git(rep, "commit", "-qm", "dados 04:06")
    git(rep, "config", "uploadpack.allowAnySHA1InWant", "true")
    return rep, git(rep, "rev-parse", "HEAD")


@pytest.fixture
def hoje(area, publicado, github18, monkeypatch):
    """Máquina nova. No ar: só dias de dezembro; 11/12 perdido por erro da INLOG, 12/12 sem coleta confirmado, 18/12 perdido por erro."""
    for slug in coletor.CIDADES:
        dias = {d: marca(m=95) for d in NOVOS}
        dias.update({"2026-12-11": dict(DESISTIU), "2026-12-12": dict(SEM_COLETA), "2026-12-18": dict(DESISTIU), DIA: marca(s="parcial", m=40)})
        publicado[pasta(slug) + "index.json"] = {"dias": dias, "manual": ["pedido-novo"]}
    monkeypatch.setattr(coletor, "ANTIGOS_DE", github18[1])
    monkeypatch.setattr(coletor, "VOLTA_REPO", str(github18[0]))
    return area


def test_dias_antigos_voltam_com_o_arquivo_e_a_marca(hoje, github18, capsys):
    coletor.trazer_dias_antigos(DIA)
    for slug in coletor.CIDADES:
        dias = dias_locais(hoje, slug)
        assert sorted(dias) == ANTIGOS + NOVOS + [DIA]
        assert dias["2026-10-02"] == velho()
        assert arquivo(hoje, slug, "2026-10-02").read_bytes() == (github18[0] / pasta(slug) / "2026-10-02.enc.json").read_bytes()
        assert dias["2026-10-04"]["s"] == "vazio" and not arquivo(hoje, slug, "2026-10-04").exists()
        assert json.loads(local(hoje, slug).read_text())["manual"] == ["pedido-novo"]
    assert capsys.readouterr().out.strip() == "dias antigos de volta ao histórico: 72, 0 falhas"   # 12 cidades: 5 antigos e 11/12


def test_dia_perdido_por_erro_da_inlog_volta(hoje):
    coletor.trazer_dias_antigos(DIA)
    assert dias_locais(hoje, "anapolis")["2026-12-11"] == velho()
    assert "18/12" in arquivo(hoje, "anapolis", "2026-12-11").read_text()


@pytest.mark.parametrize("d, marca_de_agora", [("2026-12-12", SEM_COLETA), ("2026-12-13", marca(m=95)), ("2026-12-18", DESISTIU), (DIA, marca(s="parcial", m=40))],
                         ids=["sem coleta confirmado", "dia bom", "dia que estava aberto em 18/12", "hoje"])
def test_o_que_esta_certo_fica_como_esta(hoje, d, marca_de_agora):
    coletor.trazer_dias_antigos(DIA)
    assert dias_locais(hoje, "trindade")[d] == marca_de_agora
    assert not arquivo(hoje, "trindade", d).exists()


def test_roda_uma_vez_por_execucao_e_nao_depende_da_outra_volta(hoje, monkeypatch, capsys):
    (hoje / "coletor" / "cache").mkdir(parents=True, exist_ok=True)
    (hoje / "coletor" / "cache" / "volta.json").write_text('{"dias": 0}')   # a volta de 24/12 já rodou nesta execução
    coletor.trazer_dias_antigos(DIA)
    assert "72, 0 falhas" in capsys.readouterr().out
    monkeypatch.setattr(coletor, "VOLTA_REPO", "nao-existe")
    coletor.trazer_dias_antigos(DIA)
    assert capsys.readouterr().out == ""


def test_outra_execucao_nao_mexe_no_que_ja_voltou(hoje, publicado, capsys):
    """O fundo já refez 02/10 na versão nova: a execução seguinte não pode pôr a versão velha por cima."""
    coletor.trazer_dias_antigos(DIA)
    for slug in coletor.CIDADES:
        publicado[pasta(slug) + "index.json"] = json.loads(local(hoje, slug).read_text())
        publicado[pasta(slug) + "index.json"]["dias"]["2026-10-02"] = marca(m=99, rt=9000)
        for a in local(hoje, slug).parent.iterdir():
            a.unlink()
    (hoje / "coletor" / "cache" / "antigos.json").unlink()
    capsys.readouterr()
    coletor.trazer_dias_antigos(DIA)
    assert capsys.readouterr().out.strip() == "dias antigos de volta ao histórico: 0, 0 falhas"
    assert not local(hoje, "jatai").exists()


def test_para_depois_do_prazo(hoje, capsys):
    coletor.trazer_dias_antigos("2027-01-11")
    assert capsys.readouterr().out == "" and not local(hoje, "jatai").exists()


def test_falha_no_meio_continua_na_proxima_rodada(hoje, monkeypatch):
    certo = coletor.ANTIGOS_DE
    monkeypatch.setattr(coletor, "ANTIGOS_DE", "0" * 40)
    with pytest.raises(Exception):
        coletor.trazer_dias_antigos(DIA)
    monkeypatch.setattr(coletor, "ANTIGOS_DE", certo)
    coletor.trazer_dias_antigos(DIA)
    assert "2026-10-01" in dias_locais(hoje, "luziania")


def test_o_dia_que_voltou_passa_para_a_senha_nova(hoje, monkeypatch):
    monkeypatch.setenv("SENHA_SITE_ANTIGA", ANTIGA)
    coletor.trazer_dias_antigos(DIA)
    so = {"jatai": coletor.CIDADES["jatai"]}
    monkeypatch.setattr(coletor, "CIDADES", so)
    monkeypatch.setattr(coletor, "_T0", coletor.time.time())
    coletor.recriptografar(coletor.ORCAMENTO)
    e = json.loads(arquivo(hoje, "jatai", "2026-10-01").read_text())
    assert json.loads(coletor.decifrar(e, [coletor.senha_cidade("jatai")])[0])["dia"] == "2026-10-01"
    assert dias_locais(hoje, "jatai")["2026-10-01"]["k"] == coletor.CRIPTO_V


def test_os_dias_que_voltaram_passam_para_a_senha_nova_antes_dos_outros(area, publicado, monkeypatch):
    """Até ser regravado, o dia que voltou aparece no calendário e não abre. Em execução nova, a conferência dos que já
    passaram para a senha nova levaria horas na frente dele."""
    monkeypatch.setenv("SENHA_SITE_ANTIGA", ANTIGA)
    monkeypatch.setattr(coletor, "_T0", 0)   # sem sobra de tempo: só o mínimo de cada coleta
    monkeypatch.setattr(coletor, "RECRIPTO_MIN", 2)
    for slug in coletor.CIDADES:
        velhos = ANTIGOS[:2] if slug == "valparaiso" else []   # a última da lista
        publicado[pasta(slug) + "index.json"] = {"dias": dict({d: marca() for d in NOVOS}, **{d: velho() for d in velhos})}
        for d in NOVOS + velhos:
            arq = area / "x.json"
            coletor.criptografar(b"{}", str(arq), True, senha=ANTIGA if d in velhos else coletor.senha_cidade(slug),
                                 it=coletor.ITERACOES if d in velhos else coletor.ITER_CIDADE)
            publicado[pasta(slug) + d + ".enc.json"] = json.loads(arq.read_text())
    coletor.recriptografar(200)
    assert [dias_locais(area, "valparaiso")[d].get("k") for d in ANTIGOS[:2]] == [coletor.CRIPTO_V] * 2
    for d in ANTIGOS[:2]:
        assert coletor.decifrar(json.loads(arquivo(area, "valparaiso", d).read_text()), [coletor.senha_cidade("valparaiso")])[0] == b"{}"


def test_o_log_da_troca_conta_cada_dia_uma_vez(area, publicado, monkeypatch, capsys):
    monkeypatch.setenv("SENHA_SITE_ANTIGA", ANTIGA)
    monkeypatch.setattr(coletor, "_T0", 0)
    monkeypatch.setattr(coletor, "RECRIPTO_MIN", 1)
    publicado[pasta("jatai") + "index.json"]["dias"] = {d: velho() for d in ANTIGOS}
    publicado[pasta("luziania") + "index.json"] = Resposta(503, "fora do ar")
    arq = area / "x.json"
    coletor.criptografar(b"{}", str(arq), True, senha=ANTIGA, it=coletor.ITERACOES)
    publicado[pasta("jatai") + ANTIGOS[-1] + ".enc.json"] = json.loads(arq.read_text())
    coletor.recriptografar(200)
    esperado = 10 * len(DIAS) + len(ANTIGOS) - 1
    assert "1 dias do histórico regravados nesta rodada, 0 já estavam com a senha nova, 1 falhas, faltam %d" % esperado in capsys.readouterr().out


def test_github_sem_responder_nao_segura_a_coleta_na_troca_da_senha(hoje, publicado, monkeypatch):
    monkeypatch.setenv("SENHA_SITE_ANTIGA", ANTIGA)
    monkeypatch.setattr(coletor, "_T0", 0)
    monkeypatch.setattr(coletor, "RECRIPTO_MIN", 3)
    for slug in coletor.CIDADES:   # os índices já estão na máquina
        coletor.usar_cidade(slug)
        coletor.salvar_indice(coletor.indice_hist(), DIA)
    pedidos = []

    def preso(url, **k):
        pedidos.append(url)
        raise coletor.requests.Timeout("tempo esgotado")
    monkeypatch.setattr(coletor.requests, "get", preso)
    coletor.recriptografar(200)
    assert len(pedidos) == 3


@pytest.mark.parametrize("quebra", ["trazer_dias_de_volta", "trazer_dias_antigos"])
def test_uma_volta_que_falha_nao_impede_a_outra_nem_a_coleta(area, monkeypatch, capsys, quebra):
    ordem = []
    for nome in ("trazer_dias_de_volta", "trazer_dias_antigos", "trazer_dia_18", "pedidos_manuais", "usuarios", "recriptografar", "atualizar_pesos",
                 "refazer_medias", "atualizar_conclusao", "alertas", "hoje_cidade"):
        def etapa(*a, _n=nome, **k):
            ordem.append(_n)
            if _n == quebra:
                raise RuntimeError("git")
        monkeypatch.setattr(coletor, nome, etapa)
    monkeypatch.setattr(coletor, "entrar", lambda: None)
    monkeypatch.setattr(coletor, "indice_hist", lambda: {"dias": {}})
    monkeypatch.setattr(coletor, "proximo_dia_antigo", lambda idx, dia, feitos: None)
    monkeypatch.setattr(coletor, "_T0", coletor.time.time())
    coletor.main()
    assert ordem.index("hoje_cidade") < ordem.index("trazer_dias_antigos") < ordem.index("recriptografar")
    assert "trazer_dias_de_volta" in ordem and "trazer_dia_18" in ordem
    saida = capsys.readouterr().out
    assert "tempo total" in saida and "falhou (RuntimeError)" in saida


def test_a_publicacao_escolhida_e_a_das_04h06_de_18_12():
    """O endereço é de uma versão só: se um caractere mudar, nada volta (e o log mostra a falha)."""
    assert coletor.ANTIGOS_DE == "41646b6a62cdcfefe9fc7a917ab2d59cac8d884e"


def test_cidade_que_nao_existia_em_18_12_fica_de_fora(hoje, monkeypatch, capsys):
    novas = dict(coletor.CIDADES, **{"cidade-nova": dict(coletor.CIDADES["jatai"], slug="cidade-nova")})
    monkeypatch.setattr(coletor, "CIDADES", novas)
    coletor.trazer_dias_antigos(DIA)
    assert "dias antigos de volta ao histórico: 72, 0 falhas" in capsys.readouterr().out
