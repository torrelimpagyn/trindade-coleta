"""Chaves de leitura por cidade e função, arquivo de alertas de cada cidade e envio das chaves ao serviço de login."""
import json
import os
import sys

import pytest
import requests

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "coletor"))
import coletor  # noqa: E402

SENHA = "senha-de-teste"
PLANILHA = "https://script.google.com/macros/s/teste/exec"
SITE = "https://projeto-de-teste.supabase.co"
TOKEN = "token-de-teste-" + "0" * 32


@pytest.fixture(autouse=True)
def ambiente(tmp_path, monkeypatch):
    """Tudo em pasta temporária, sem rede e sem as variáveis novas."""
    monkeypatch.setattr(coletor, "CACHE", str(tmp_path / "cache"))
    monkeypatch.setattr(coletor, "CID", {})
    monkeypatch.setattr(coletor, "_RODADA", {})
    monkeypatch.setattr(coletor, "ITERACOES", 100000)   # só para o teste não demorar
    monkeypatch.setenv("SENHA_SITE", SENHA)
    for v in ("SENHA_SITE_ANTIGA", "SUPABASE_URL", "TOKEN_COLETOR", "ALERTAS_URL", "ALERTAS_CHAVE"):
        monkeypatch.delenv(v, raising=False)

    def sem_rede(*a, **k):
        raise AssertionError("este teste não pode acessar a rede")

    monkeypatch.setattr(requests.Session, "request", sem_rede)


def chave(cidade, funcao):
    achadas = [x["senha"] for x in coletor.chaves_do_site() if (x["cidade"], x["funcao"]) == (cidade, funcao)]
    assert len(achadas) == 1
    return achadas[0]


# ---------------------------------------------------------------- lista de chaves
def test_lista_tem_25_chaves_sem_repeticao():
    L = coletor.chaves_do_site()
    assert len(L) == 25 and len({(x["cidade"], x["funcao"]) for x in L}) == 25
    assert len({x["senha"] for x in L}) == 25
    assert {x["cidade"] for x in L if x["funcao"] == "painel"} == set(coletor.CIDADES)
    assert {x["cidade"] for x in L if x["funcao"] == "alertas"} == set(coletor.CIDADES) | {"_outras"}


def test_painel_continua_abrindo_com_a_chave_atual():
    assert chave("anapolis", "painel") == coletor.senha_cidade("anapolis")


def test_alertas_tem_chave_diferente_do_painel():
    assert chave("anapolis", "alertas") != chave("anapolis", "painel")
    assert chave("anapolis", "alertas") == coletor.senha_cidade("alertas|anapolis")


def test_sem_senha_do_site_devolve_lista_vazia(monkeypatch):
    monkeypatch.delenv("SENHA_SITE")
    assert coletor.chaves_do_site() == []


# ---------------------------------------------------------------- arquivos de alertas
VEICULOS = [["C-01", "AAA1A11", "anapolis"], ["C-02", "BBB2B22", "jatai"], ["C-03", "CCC3C33", ""], ["C-04", "DDD4D44", "anapolis"]]
ALARMES = [[1, 1000, 0, 1, 0, ""], [2, 2000, 0, 0, 1, "", -17.8, -51.7, 0], [3, 3000, 1, 0, 2, ""], [4, 4000, 1, 0, 3, "", -16.3, -48.9, 1]]
NOMES = {"Rua de Jataí": 0, "Rua de Anápolis": 1}
DADOS = {"at": "10:00", "t": 5000, "horas": 24, "url": PLANILHA, "chave": "chave-da-planilha", "tipos": ["Velocidade", "Parada"],
         "veic": VEICULOS, "A": ALARMES, "locais": list(NOMES)}


def ler(pasta, slug, senha):
    with open(os.path.join(str(pasta), slug, "alertas.enc.json")) as f:
        raw, _ = coletor.decifrar(json.load(f), [senha])
    return json.loads(raw)


@pytest.fixture
def gravado(tmp_path):
    coletor.gravar_alertas_por_cidade(DADOS, ALARMES, VEICULOS, NOMES, pasta=str(tmp_path / "c"))
    return tmp_path / "c"


def test_arquivo_de_alertas_da_cidade_nao_leva_a_chave_da_planilha(gravado):
    for slug in list(coletor.CIDADES) + ["_outras"]:
        aberto = ler(gravado, slug, chave(slug, "alertas"))
        assert aberto["url"] == "" and aberto["chave"] == ""
    assert DADOS["url"] == PLANILHA and DADOS["chave"] == "chave-da-planilha"   # o arquivo geral não muda


def test_arquivo_de_alertas_da_cidade_nao_abre_com_a_chave_do_painel(gravado):
    with pytest.raises(ValueError):
        ler(gravado, "anapolis", chave("anapolis", "painel"))


def test_arquivo_de_alertas_da_cidade_traz_so_os_caminhoes_dela(gravado):
    a = ler(gravado, "anapolis", chave("anapolis", "alertas"))
    assert a["veic"] == [VEICULOS[0], VEICULOS[3]] and a["locais"] == ["Rua de Anápolis"]
    assert a["A"] == [[1, 1000, 0, 1, 0, ""], [4, 4000, 1, 0, 1, "", -16.3, -48.9, 0]]
    assert {k: a[k] for k in ("at", "t", "horas", "tipos")} == {k: DADOS[k] for k in ("at", "t", "horas", "tipos")}
    assert ler(gravado, "_outras", chave("_outras", "alertas"))["veic"] == [VEICULOS[2]]
    assert ler(gravado, "timoteo", chave("timoteo", "alertas"))["A"] == []


def test_alertas_grava_o_arquivo_geral_com_a_senha_geral_e_a_planilha(tmp_path, monkeypatch):
    """As páginas de hoje abrem este arquivo: a senha, o endereço e a chave da planilha continuam nele."""
    monkeypatch.setenv("ALERTAS_URL", PLANILHA)
    monkeypatch.setenv("ALERTAS_CHAVE", "chave-da-planilha")
    monkeypatch.setattr(coletor, "AQUI", str(tmp_path / "coletor"))
    geral = tmp_path / "docs" / "c" / "alertas.enc.json"
    monkeypatch.setattr(coletor, "ALERTAS_ARQ", str(geral))
    agora = int(coletor.time.time() * 1000)
    alarme = {"DataHoraAlarme": "/Date(%d)/" % agora, "IdAlarme": 7, "DescricaoAlarme": "Velocidade", "Criticidade": "CRITICO",
              "IdentificadorVeiculo": "C-01", "Placa": "AAA1A11"}
    monkeypatch.setattr(coletor, "buscar_alarmes", lambda s, quando: [alarme] if quando == "HOJE" else [])
    monkeypatch.setattr(coletor, "cidade_dos_caminhoes", lambda: lambda i, p: "anapolis")
    monkeypatch.setattr(coletor, "localizar_alarmes", lambda *a: ({}, 0))
    coletor.alertas(None)
    raw, _ = coletor.decifrar(json.loads(geral.read_text()), [SENHA])
    aberto = json.loads(raw)
    assert (aberto["url"], aberto["chave"]) == (PLANILHA, "chave-da-planilha")
    assert aberto["A"] == [[7, agora, 0, 1, 0, ""]]
    da_cidade = ler(tmp_path / "docs" / "c", "anapolis", chave("anapolis", "alertas"))
    assert (da_cidade["url"], da_cidade["chave"], da_cidade["A"]) == ("", "", aberto["A"])


# ---------------------------------------------------------------- envio das chaves
class Servico:
    """requests.post de mentira: guarda os pedidos e responde o que o teste mandar."""

    def __init__(self):
        self.pedidos, self.status, self.corpo, self.erro = [], 200, {"ok": True, "mudaram": 25}, None

    def post(self, url, **k):
        self.pedidos.append(dict(k, url=url))
        if self.erro:
            raise self.erro
        r = requests.Response()
        r.status_code = self.status
        r._content = self.corpo if isinstance(self.corpo, bytes) else json.dumps(self.corpo).encode()
        return r


@pytest.fixture
def servico(monkeypatch):
    s = Servico()
    monkeypatch.setattr(coletor.requests, "post", s.post)
    monkeypatch.setenv("SUPABASE_URL", SITE)
    monkeypatch.setenv("TOKEN_COLETOR", TOKEN)
    monkeypatch.setenv("ALERTAS_URL", PLANILHA)
    monkeypatch.setenv("ALERTAS_CHAVE", "chave-da-planilha")
    return s


@pytest.mark.parametrize("valor", [None, ""], ids=["ausente", "vazia"])   # no GitHub, a que não existe chega vazia
@pytest.mark.parametrize("falta", ["SUPABASE_URL", "TOKEN_COLETOR", "SENHA_SITE"])
def test_sem_variaveis_nao_chama_a_rede(servico, monkeypatch, capsys, falta, valor):
    monkeypatch.delenv(falta) if valor is None else monkeypatch.setenv(falta, valor)
    coletor.enviar_chaves()
    assert servico.pedidos == [] and capsys.readouterr().out == ""


def test_envia_uma_vez_e_nao_repete_com_a_mesma_carga(servico, capsys):
    coletor.enviar_chaves()
    coletor.enviar_chaves()
    assert len(servico.pedidos) == 1 and capsys.readouterr().out == ""


def test_envia_de_novo_quando_uma_chave_muda(servico, monkeypatch):
    coletor.enviar_chaves()
    monkeypatch.setenv("SENHA_SITE", "outra-senha-de-teste")
    coletor.enviar_chaves()
    assert len(servico.pedidos) == 2


def test_envia_de_novo_depois_de_2_horas(servico, monkeypatch):
    relogio = [1_800_000_000.0]
    monkeypatch.setattr(coletor.time, "time", lambda: relogio[0])
    coletor.enviar_chaves()
    relogio[0] += 7199
    coletor.enviar_chaves()
    assert len(servico.pedidos) == 1
    relogio[0] += 1
    coletor.enviar_chaves()
    assert len(servico.pedidos) == 2


@pytest.mark.parametrize("endereco", [SITE, SITE + "/"])
def test_envia_para_a_funcao_coletor_com_o_token_so_no_cabecalho(servico, monkeypatch, endereco):
    monkeypatch.setenv("SUPABASE_URL", endereco)
    coletor.enviar_chaves()
    p = servico.pedidos[0]
    assert p["url"] == SITE + "/functions/v1/coletor"
    assert p["headers"] == {"x-coletor-token": TOKEN} and p["timeout"] == 10
    assert p["allow_redirects"] is False   # o token não segue para outro endereço
    assert p["json"] == {"chaves": coletor.chaves_do_site(), "tratativas": {"url": PLANILHA, "chave": "chave-da-planilha"}}
    corpo = json.dumps(p["json"])
    assert TOKEN not in corpo and SENHA not in corpo


def test_erro_de_rede_so_imprime_o_tipo(servico, capsys):
    servico.erro = requests.ConnectionError("%s recusou %s" % (SITE, TOKEN))
    coletor.enviar_chaves()
    assert capsys.readouterr().out == "ERRO no envio das chaves (ConnectionError)\n"
    servico.erro = None
    coletor.enviar_chaves()
    assert len(servico.pedidos) == 2


def test_resposta_401_nao_marca_como_enviado(servico, capsys):
    servico.status, servico.corpo = 401, {"erro": "texto que não pode ir para o log"}
    coletor.enviar_chaves()
    assert capsys.readouterr().out == "ERRO no envio das chaves (401)\n"
    servico.status, servico.corpo = 200, {"ok": True, "mudaram": 0}
    coletor.enviar_chaves()
    assert len(servico.pedidos) == 2
    coletor.enviar_chaves()
    assert len(servico.pedidos) == 2


@pytest.mark.parametrize("corpo", [b"<html>pausado</html>", {"ok": False}, []], ids=["página", "recusa", "lista"])
def test_resposta_200_sem_confirmacao_nao_marca_como_enviado(servico, capsys, corpo):
    servico.corpo = corpo
    coletor.enviar_chaves()
    saida = capsys.readouterr().out
    assert saida.startswith("ERRO no envio das chaves (") and saida.count("\n") == 1 and "pausado" not in saida
    coletor.enviar_chaves()
    assert len(servico.pedidos) == 2


@pytest.mark.parametrize("falta", ["ALERTAS_URL", "ALERTAS_CHAVE"])
def test_sem_planilha_envia_so_as_chaves(servico, monkeypatch, falta):
    monkeypatch.setenv(falta, "")
    coletor.enviar_chaves()
    assert servico.pedidos[0]["json"] == {"chaves": coletor.chaves_do_site()}


@pytest.mark.parametrize("conteudo", ["", "[]", '{"h": 1, "t": "x"}'])
def test_registro_do_envio_estragado_envia_de_novo(servico, tmp_path, conteudo):
    (tmp_path / "cache").mkdir()
    (tmp_path / "cache" / "chaves_enviadas.json").write_text(conteudo)
    coletor.enviar_chaves()
    coletor.enviar_chaves()
    assert len(servico.pedidos) == 1


def test_registro_do_envio_nao_guarda_chaves_nem_token(servico, tmp_path):
    coletor.enviar_chaves()
    texto = (tmp_path / "cache" / "chaves_enviadas.json").read_text()
    assert set(json.loads(texto)) == {"h", "t"}
    for x in [TOKEN, SENHA, "chave-da-planilha"] + [c["senha"] for c in coletor.chaves_do_site()]:
        assert x not in texto


def test_erro_inesperado_no_envio_nao_para_a_coleta(monkeypatch, capsys):
    def quebra(prontas):
        raise OSError("texto que não pode ir para o log")
    monkeypatch.setattr(coletor, "enviar_chaves", quebra)
    assert coletor.enviar() is False
    assert capsys.readouterr().out == "ERRO no envio das chaves (OSError)\n"


def test_com_senha_forte_vao_as_chaves_do_historico_e_as_cidades_prontas(servico, monkeypatch, tmp_path):
    monkeypatch.setenv("SENHA_SITE", "Ab0_-" * 8 + "xyz")
    servico.corpo = {"ok": True, "mudaram": 37, "com_anterior": ["jatai", "_outras", "cidade-que-nao-existe", 7]}
    assert coletor.enviar_chaves() is True
    p = servico.pedidos[0]["json"]
    assert p["prontas"] == [] and len(p["chaves"]) == 37 and len({x["senha"] for x in p["chaves"]}) == 37
    assert {x["cidade"] for x in p["chaves"] if x["funcao"] == "hist"} == set(coletor.CIDADES)
    assert coletor.ultimo_envio()["ca"] == ["jatai", "_outras"]
    assert coletor.enviar_chaves(["jatai"]) is True and servico.pedidos[1]["json"]["prontas"] == ["jatai"]
