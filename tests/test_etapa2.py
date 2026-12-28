"""Troca da senha do site: com que senha cada rodada grava, a chave própria do histórico e a regravação até o fim.

O GitHub, o serviço de login e a INLOG são de mentira; as senhas e os dados, inventados."""
import base64
import datetime as dt
import hashlib
import hmac
import json
import os
import re
import shutil
import subprocess
import sys
import time
import types

import pytest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_historico import Resposta, area, coletor, marca, pasta  # noqa: E402,F401

HOJE = "senha-de-hoje"
FORTE = "Abcdefghij0123456789Abcdefghij0123456789XYZ"
OUTRA_FORTE = FORTE[::-1]
SITE, TOKEN = "https://projeto-de-teste.supabase.co", "token-de-teste-" + "0" * 32
CIDS = list(coletor.CIDADES)
DIA = (dt.datetime.now(coletor.TZ) - dt.timedelta(hours=4)).date()
VERDADE = types.SimpleNamespace(time=time.time, sleep=time.sleep, monotonic=time.monotonic)


def ha(n):
    return (DIA - dt.timedelta(days=n)).isoformat()


def chave(funcao, slug, mestra):
    """A conta do contrato, escrita de novo aqui para não depender do coletor."""
    nome = slug if funcao == "painel" else funcao + "|" + slug
    return base64.urlsafe_b64encode(hmac.new(mestra.encode(), ("tc-cidade|" + nome).encode(), hashlib.sha256).digest()).decode().rstrip("=")


# ================================================================ trava como a do Linux
class Trava:
    """flock de mentira: como no Linux, quem tem a trava é a abertura do arquivo. Outra abertura espera, mesmo no mesmo
    processo, e fechar o arquivo solta. Depois do prazo dá erro, em vez de ficar parada para sempre."""
    LOCK_EX = 2

    def __init__(self, prazo=5):
        self.prazo = prazo

    def flock(self, f, op):
        fim = VERDADE.monotonic() + self.prazo
        while True:
            try:
                if sys.platform == "win32":
                    import msvcrt
                    f.seek(1 << 20)
                    return msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
                return REAL.flock(f, REAL.LOCK_EX | REAL.LOCK_NB)
            except OSError:
                if VERDADE.monotonic() > fim:
                    raise TimeoutError("a trava não foi solta")
                VERDADE.sleep(.005)


REAL = None if sys.platform == "win32" else sys.modules["fcntl"]


# ================================================================ GitHub, banco e INLOG
class Banco:
    """A função "coletor" do serviço de login, como no contrato."""

    def __init__(self):
        self.atual, self.antes, self.cargas, self.fora, self.antigo = {}, {}, [], False, False

    def post(self, url, json=None, headers=None, **k):
        assert url == SITE + "/functions/v1/coletor" and headers == {"x-coletor-token": TOKEN}
        self.cargas.append(json)
        if self.fora:
            raise coletor.requests.ConnectionError("fora")
        if self.antigo and ("prontas" in json or any(x["funcao"] == "hist" for x in json["chaves"])):
            return Resposta(400, {"erro": "função"})
        mudaram, enviadas = 0, {}
        for x in json["chaves"]:
            c = (x["cidade"], x["funcao"])
            enviadas[c] = x["senha"]
            if self.atual.get(c) != x["senha"]:
                mudaram += 1
                L = self.antes.setdefault(c, [])
                if self.atual.get(c) and self.atual[c] not in L:
                    L.append(self.atual[c])
                self.atual[c] = x["senha"]
                if x["senha"] in L:
                    L.remove(x["senha"])
        for slug in json.get("prontas") or []:
            minhas = [c for c in self.atual if c[0] == slug]
            if all(enviadas.get(c) == self.atual[c] for c in minhas):
                for c in minhas:
                    self.antes.pop(c, None)
        r = {"ok": True, "mudaram": mudaram}
        if "prontas" in json:   # à carga de hoje, a resposta é a de hoje
            r["com_anterior"] = self.com_anterior()
        return Resposta(200, r)

    def com_anterior(self):
        return sorted({c[0] for c, L in self.antes.items() if L})

    def chaves(self, slug, funcao):
        """O que um login com a função recebe para a cidade."""
        fs = ("hist", "painel") if funcao == "hist" else (funcao,)
        return [s for f in fs for s in [self.atual.get((slug, f))] + self.antes.get((slug, f), []) if s]


class Mundo:
    def __init__(self, area, monkeypatch):
        self.area, self.mp, self.ramo, self.banco = area, monkeypatch, {}, Banco()
        self.t, self.logins, self.montados, self.falha, self.inlog = 1_800_000_000.0, 0, [], {}, {}
        self.docs, self.publicou = area / "docs", 0

    # ------------------------------------------------ publicado
    def get(self, url, timeout=None, **k):
        self.t += .3
        p = url.split("/dados/", 1)[1].split("?")[0]
        f = self.falha.get(p, self.falha.get("*"))
        if isinstance(f, Exception):
            raise f
        if f is not None:
            return f
        return Resposta(200, self.ramo[p]) if p in self.ramo else Resposta(404, "404: Not Found")

    def fechar(self, conteudo, senha, it=100000):
        """O conteúdo criptografado com uma senha, sem passar pela escolha de chave do coletor."""
        sal, iv = os.urandom(16), os.urandom(12)
        raw = coletor.gzip.compress(json.dumps(conteudo).encode(), 1)
        b = lambda v: base64.b64encode(v).decode()
        return {"v": 1, "it": it, "sal": b(sal), "iv": b(iv), "z": 1,
                "dados": b(coletor.AESGCM(coletor.chave_de(senha, sal, it)).encrypt(iv, raw, None))}

    def semear(self, mestra, dias, slugs=CIDS):
        """Tudo o que está no ramo dados, gravado com as chaves que saem de uma senha do formato anterior."""
        for slug in slugs:
            raiz = pasta(slug)[:-5]
            self.ramo[pasta(slug) + "index.json"] = {"dias": {d: marca(ph="x", pd=1, n=1) for d in dias}}
            for d in dias:
                self.ramo[pasta(slug) + d + ".enc.json"] = self.fechar(dia_de(d), chave("painel", slug, mestra))
            self.ramo[raiz + "dados.enc.json"] = self.fechar({"dia": dias[0], "S": []}, chave("painel", slug, mestra))
            self.ramo["c/%s/ruas.enc.json" % slug] = self.fechar({"ruas": {"Rua 1|Centro": 5}}, chave("painel", slug, mestra))
            self.ramo["c/%s/conclusao.enc.json" % slug] = self.fechar({"v": coletor.CONCL_V, "d": {ha(150): {"1001": ["10:00", 99]}}, "dv": {}},
                                                                      chave("painel", slug, mestra))
        for slug in slugs + ["_outras"]:
            self.ramo["c/%s/alertas.enc.json" % slug] = self.fechar(ALERTAS, chave("alertas", slug, mestra))
        self.ramo["c/alertas.enc.json"] = self.fechar(ALERTAS, mestra, 600000)
        self.banco.atual = {(s, "painel"): chave("painel", s, mestra) for s in CIDS}
        self.banco.atual.update({(s, "alertas"): chave("alertas", s, mestra) for s in CIDS + ["_outras"]})

    def publicar(self):
        """O que publicar() faz no workflow: junta docs/ ao que já está no ramo."""
        for p in self.docs.rglob("*.json"):
            rel = p.relative_to(self.docs).as_posix()
            if p.name != "consulta_dados.json":
                self.ramo[rel] = json.loads(p.read_text())
        if (self.area / "coletor" / "cache" / "sem_alertas_gerais").exists():
            self.ramo.pop("c/alertas.enc.json", None)
        self.publicou += 1

    # ------------------------------------------------ execuções
    def secrets(self, nova, antiga=None):
        self.mp.setenv("SENHA_SITE", nova)
        self.mp.setenv("SENHA_SITE_ANTIGA", antiga or "")
        self.execucao()

    def execucao(self):
        """Outra execução do workflow: máquina nova, com docs/ sem dados e cache vazio."""
        for p in self.docs.rglob("*.json"):
            if p.name != "consulta_dados.json":
                p.unlink()
        shutil.rmtree(coletor.CACHE, ignore_errors=True)

    def processo(self, fundo=False):
        """O que um processo novo não herda do anterior."""
        for nome in ("_RESP", "_CHAVES", "_CONCL", "_FORA", "_RODADA", "_TRAVAS", "ASSIN_ROTA"):
            getattr(coletor, nome).clear()
        self.mp.setattr(coletor, "_T0", self.t)
        self.mp.setattr(coletor, "_SAL", os.urandom(16))
        self.mp.setattr(coletor, "FUNDO", [False])
        coletor.CID = {}

    def rodada(self, publica=True):
        """Uma coleta e a publicação dela. Devolve False se a coleta parou sem publicar."""
        self.processo()
        self.t += max(0, 300 - (self.t - getattr(self, "_ini", 0)))
        self._ini = self.t
        coletor._T0 = self.t
        try:
            coletor.main()
        except SystemExit as e:
            assert e.code == 1
            return False
        if publica:
            self.publicar()
        return True

    def fundo(self):
        self.processo()
        return coletor.refazer_saida()

    # ------------------------------------------------ conferências
    def indice(self, slug):
        return self.ramo[pasta(slug) + "index.json"]["dias"]

    def ks(self):
        return [v.get("k") for s in CIDS for v in self.indice(s).values() if v["s"] in ("final", "parcial")]

    def abre(self, caminho, *senhas):
        try:
            return json.loads(coletor.decifrar(self.ramo[caminho], list(senhas))[0])
        except ValueError:
            return None

    def conferir_logins(self):
        """O que não pode falhar nunca: tudo o que está no ar abre com o que o banco entrega agora a quem tem login."""
        for s in CIDS:
            raiz = pasta(s)[:-5]
            assert self.abre(raiz + "dados.enc.json", *self.banco.chaves(s, "painel")) is not None, s
            for d, v in self.indice(s).items():
                if v["s"] in ("final", "parcial") and not v.get("kf"):
                    x = self.abre(pasta(s) + d + ".enc.json", *self.banco.chaves(s, "hist"))
                    assert x is not None and x["dia"] == d, (s, d, v)
        for s in CIDS + ["_outras"]:
            assert self.abre("c/%s/alertas.enc.json" % s, *self.banco.chaves(s, "alertas")) is not None, s


ALERTAS = {"tipos": ["Velocidade"], "veic": [], "A": [], "locais": [], "url": "", "chave": ""}


def dia_de(d, pct=97):
    return {"dia": d, "ap": coletor.AP_V, "ph": "x", "S": [{"s": "1001", "sit": "FINALIZADO", "pct": pct, "peso": 10}]}


@pytest.fixture
def mundo(area, monkeypatch):
    """12 cidades com 6 dias fechados e tudo gravado com a senha de hoje. A chave AES é derivada sem as 100 mil voltas."""
    m = Mundo(area, monkeypatch)
    cache = area / "coletor" / "cache"
    monkeypatch.setitem(sys.modules, "fcntl", Trava())
    monkeypatch.setattr(coletor, "chave_de", lambda s, sal, it: hashlib.sha256(s.encode() + sal + str(it).encode()).digest())
    monkeypatch.setattr(coletor.time, "time", lambda: m.t)
    monkeypatch.setattr(coletor.time, "sleep", lambda s: setattr(m, "t", m.t + s))
    monkeypatch.setattr(coletor.requests, "get", m.get)
    monkeypatch.setattr(coletor.requests, "post", m.banco.post)
    for nome, arq in (("LOCAL_ARQ", "alarmes_local.json"), ("LOGIN_RECUSADO", "login_recusado.json"), ("MANUAL_ARQ", "sem-pedidos.json")):
        monkeypatch.setattr(coletor, nome, str(cache / arq))
    monkeypatch.setattr(coletor, "ALERTAS_ARQ", str(area / "docs" / "c" / "alertas.enc.json"))
    for nome, valor in (("SUPABASE_URL", SITE), ("TOKEN_COLETOR", TOKEN), ("ALERTAS_URL", "https://planilha"), ("ALERTAS_CHAVE", "chave-da-planilha")):
        monkeypatch.setenv(nome, valor)

    def entrar():
        m.logins += 1

    def montar(s, d, cad, at):
        m.t += 6
        m.montados.append((coletor.CID["slug"], d))
        pct = m.inlog.get((coletor.CID["slug"], d), m.inlog.get(coletor.CID["slug"], 97))
        if callable(pct):
            pct = pct()
        if pct is None:
            coletor.falha("resposta inesperada da INLOG")
        return dict(dia_de(d, pct), at=at), []
    alarme = lambda k, s: {"DataHoraAlarme": "/Date(%d)/" % (m.t * 1000), "IdAlarme": k, "DescricaoAlarme": "Velocidade", "Criticidade": "CRITICO",
                           "IdentificadorVeiculo": s, "Placa": s}
    for nome, f in (("entrar", entrar), ("montar", montar), ("cad_cidade", lambda: {}), ("buscar_varios", lambda *a, **k: None),
                    ("pegar_json", lambda s, url: {"Data": {"Data": []}}), ("conferir_tudo", lambda *a: 0), ("esperar_coleta", lambda fim: None),
                    ("trazer_dias_antigos", lambda dia: None), ("cidade_dos_caminhoes", lambda: lambda i, p: "" if i == "_outras" else i),
                    ("buscar_alarmes", lambda s, quando: [alarme(k, x) for k, x in enumerate(CIDS + ["_outras"], 1)] if quando == "HOJE" else [])):
        monkeypatch.setattr(coletor, nome, f)
    for slug in CIDS:
        monkeypatch.setitem(coletor.CIDADES[slug], "dias_busca", 1)   # só ontem: os dias mais antigos que faltam não são buscados
        p = m.docs / pasta(slug)[:-5] / "consulta_dados.json"
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps({"streets": [["Rua 1", "Centro", [], coletor.enc([(-16.6, -49.2), (-16.6, -49.201)])]]}))
    m.semear(HOJE, [ha(n) for n in range(1, 7)])
    m.secrets(HOJE)
    return m


def test_a_trava_de_mentira_disputa_no_mesmo_processo_e_solta_ao_fechar(tmp_path):
    t, arq = Trava(prazo=.05), tmp_path / "x.lock"
    with open(arq, "w") as a:
        t.flock(a, t.LOCK_EX)
        with open(arq, "w") as b, pytest.raises(TimeoutError):
            t.flock(b, t.LOCK_EX)
    with open(arq, "w") as c:
        t.flock(c, t.LOCK_EX)


# ================================================================ chaves
@pytest.mark.parametrize("senha, sim", [(FORTE, True), ("a_-" + FORTE[3:], True), (FORTE[:42], False), (FORTE + "x", False), ("é" + FORTE[1:], False),
                                        ("!" + FORTE[1:], False), (FORTE + "\n", False), (HOJE, False), ("", False)])
def test_senha_forte_tem_43_caracteres_do_formato(senha, sim):
    assert coletor.forte(senha) is sim


def test_cada_funcao_tem_a_sua_chave():
    for f in ("painel", "alertas", "hist"):
        assert coletor.chave_leitura(f, "jatai", FORTE) == chave(f, "jatai", FORTE)
    for f in ("painel", "alertas"):
        assert coletor.chave_leitura(f, "jatai", HOJE) == chave(f, "jatai", HOJE)
    assert coletor.chave_leitura("hist", "jatai", HOJE) == chave("painel", "jatai", HOJE)   # formato anterior: a do painel


def test_ordem_das_chaves_que_abrem(mundo):
    mundo.secrets(FORTE, HOJE)
    mundo.processo()
    k = lambda f, m: chave(f, "jatai", m)
    assert coletor.senhas_abrir("jatai", "hist") == [k("hist", FORTE), k("painel", FORTE), k("painel", HOJE), FORTE, HOJE]
    assert coletor.senhas_abrir("jatai", "painel") == [k("painel", FORTE), k("painel", HOJE), FORTE, HOJE]
    assert coletor.senhas_abrir("jatai", "alertas") == [k("alertas", FORTE), k("alertas", HOJE), FORTE, HOJE]
    coletor._RODADA["s"] = "antiga"   # rodada que ainda grava com a senha de antes: a chave dela vem primeiro
    assert coletor.senhas_abrir("jatai", "hist") == [k("painel", HOJE), k("hist", FORTE), k("painel", FORTE), HOJE, FORTE]


@pytest.mark.parametrize("sobra", [" ", "\n", "\r\n"])
def test_espaco_nas_pontas_dos_secrets_nao_conta(mundo, sobra):
    mundo.secrets(sobra + FORTE + sobra, HOJE + sobra)
    assert mundo.rodada()
    assert mundo.abre("dados.enc.json", chave("painel", "trindade", FORTE)) and 3 in mundo.ks()


def test_com_a_senha_de_hoje_nada_muda(mundo, capsys):
    """Chaves, arquivos e carga iguais aos de antes; só a marca k nos dias novos."""
    assert mundo.rodada() and mundo.rodada()
    assert "ERRO" not in capsys.readouterr().out
    mundo.conferir_logins()
    for s in CIDS:
        p = chave("painel", s, HOJE)
        for arq in (pasta(s)[:-5] + "dados.enc.json", "c/%s/ruas.enc.json" % s, "c/%s/conclusao.enc.json" % s,
                    pasta(s) + ha(0) + ".enc.json", pasta(s) + ha(1) + ".enc.json"):
            assert mundo.abre(arq, p) is not None, arq
        assert mundo.indice(s)[ha(0)]["k"] == 2
    geral = mundo.abre("c/alertas.enc.json", HOJE)
    assert (geral["url"], geral["chave"], len(geral["A"])) == ("https://planilha", "chave-da-planilha", 13)
    assert set(mundo.ks()) == {2}
    assert len(mundo.banco.cargas) == 1 and set(mundo.banco.cargas[0]) == {"chaves", "tratativas"} and len(mundo.banco.cargas[0]["chaves"]) == 25


def test_com_o_banco_de_hoje_a_carga_de_hoje_e_aceita_e_a_troca_nao_comeca(mundo, capsys):
    mundo.banco.antigo = True
    assert mundo.rodada() and "ERRO" not in capsys.readouterr().out
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada() and "ERRO no envio das chaves (400)" in capsys.readouterr().out
    assert set(mundo.ks()) == {2} and mundo.abre("dados.enc.json", chave("painel", "trindade", HOJE))
    mundo.conferir_logins()


def test_dia_com_senha_forte_abre_com_a_chave_do_historico_e_nao_com_a_do_painel(mundo):
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada()
    arq = pasta("jatai") + ha(0) + ".enc.json"
    assert mundo.indice("jatai")[ha(0)]["k"] == 3
    assert mundo.abre(arq, chave("hist", "jatai", FORTE)) and mundo.abre(arq, chave("painel", "jatai", FORTE), FORTE) is None
    assert mundo.abre("c/jatai/dados.enc.json", chave("painel", "jatai", FORTE))


# ================================================================ com que senha a rodada grava
def senha_no_ar(m, slug="trindade"):
    e = pasta(slug)[:-5] + "dados.enc.json"
    return next((s for s in (HOJE, FORTE, OUTRA_FORTE) if m.abre(e, chave("painel", slug, s))), None)


def test_dia_normal_e_troca_ja_feita_gravam_com_a_senha_do_site_mesmo_sem_resposta(mundo, capsys):
    mundo.banco.fora = True
    assert mundo.rodada() and senha_no_ar(mundo) == HOJE
    mundo.secrets(FORTE, HOJE)
    mundo.ramo["c/jatai/dados.enc.json"] = mundo.fechar({"dia": ha(0), "S": []}, chave("painel", "jatai", FORTE))   # uma só já com a nova
    assert mundo.rodada() and senha_no_ar(mundo) == FORTE
    assert "ERRO no envio das chaves (ConnectionError)" in capsys.readouterr().out


def test_ida_com_a_confirmacao_grava_com_a_senha_nova(mundo):
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada() and senha_no_ar(mundo) == FORTE
    c = mundo.banco.cargas[0]
    assert len(c["chaves"]) == 37 and c["prontas"] == [] and c["tratativas"] == {"url": "https://planilha", "chave": "chave-da-planilha"}
    assert {(x["cidade"], x["funcao"], x["senha"]) for x in c["chaves"] if x["funcao"] == "hist"} == {(s, "hist", chave("hist", s, FORTE)) for s in CIDS}
    mundo.conferir_logins()


def test_ida_sem_a_confirmacao_a_rodada_inteira_fica_com_a_senha_de_antes(mundo, capsys):
    mundo.secrets(FORTE, HOJE)
    mundo.banco.fora = True
    assert mundo.rodada()
    assert {senha_no_ar(mundo, s) for s in CIDS} == {HOJE} and set(mundo.ks()) == {2}
    mundo.conferir_logins()
    geral = mundo.abre("c/alertas.enc.json", HOJE)
    assert (geral["url"], geral["chave"], len(geral["A"])) == ("", "", 13)
    saida = capsys.readouterr().out
    assert "ERRO no envio das chaves (ConnectionError)" in saida
    assert "faltam 0" not in saida   # quem acompanha não pode ler que terminou


def test_sem_o_servico_de_login_cadastrado_a_troca_nao_comeca_e_o_log_avisa(mundo, monkeypatch, capsys):
    monkeypatch.setenv("TOKEN_COLETOR", "")
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada() and senha_no_ar(mundo) == HOJE
    assert "ERRO" in capsys.readouterr().out


def test_volta_grava_com_a_senha_comum_mesmo_sem_a_confirmacao(mundo):
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada()
    mundo.secrets(HOJE, FORTE)
    mundo.banco.fora = True
    n = len(mundo.banco.cargas)
    assert mundo.rodada() and senha_no_ar(mundo) == HOJE
    c = mundo.banco.cargas[n]
    assert set(c) == {"chaves", "tratativas"} and len(c["chaves"]) == 25
    mundo.conferir_logins()


@pytest.mark.parametrize("errada", [FORTE[:42], "!" + FORTE[1:], "outra-senha-comum"])
def test_senha_fora_do_formato_nao_envia_e_grava_com_a_de_antes(mundo, capsys, errada):
    mundo.secrets(errada, HOJE)
    assert mundo.rodada()
    assert mundo.banco.cargas == [] and {senha_no_ar(mundo, s) for s in CIDS} == {HOJE} and set(mundo.ks()) == {2}
    assert "ERRO: senha do site fora do formato" in capsys.readouterr().out
    assert mundo.abre("c/alertas.enc.json", HOJE)["chave"] == ""


@pytest.mark.parametrize("nova, antiga", [(FORTE, OUTRA_FORTE), (FORTE, None), (FORTE, FORTE), ("trocada", "tambem trocada")],
                         ids=["as duas erradas", "sem a de antes", "secrets iguais", "comuns"])
def test_secret_errado_para_sem_enviar_sem_gravar_e_sem_entrar_na_inlog(mundo, capsys, nova, antiga):
    mundo.secrets(nova, antiga)
    assert mundo.rodada() is False and mundo.rodada() is False
    assert mundo.banco.cargas == [] and mundo.logins == 0
    assert [p for p in mundo.docs.rglob("*.json") if p.name != "consulta_dados.json"] == []
    assert "ERRO: nenhuma das senhas abre o que está publicado" in capsys.readouterr().out


def test_secrets_iguais_no_dia_normal_seguem(mundo):
    mundo.secrets(HOJE, HOJE)
    assert mundo.rodada() and senha_no_ar(mundo) == HOJE


@pytest.mark.parametrize("resposta", [Resposta(503, "fora"), Resposta(429, "muitos"), Resposta(200, "<html>"), Resposta(404, "404: Not Found"),
                                      coletor.requests.ConnectionError("rede")])
def test_rede_fora_na_primeira_rodada_para_sem_publicar(mundo, resposta):
    mundo.secrets(FORTE, HOJE)
    mundo.falha["*"] = resposta
    assert mundo.rodada() is False and mundo.banco.cargas == [] and mundo.logins == 0
    mundo.falha.clear()
    assert mundo.rodada() and senha_no_ar(mundo) == FORTE


@pytest.mark.parametrize("banco_fora, fica", [(False, FORTE), (True, HOJE)])
def test_rede_fora_depois_vale_a_decisao_ja_tomada(mundo, banco_fora, fica):
    mundo.secrets(FORTE, HOJE)
    mundo.banco.fora = banco_fora
    assert mundo.rodada()
    mundo.banco.fora = False
    mundo.falha["*"] = Resposta(503, "fora")
    assert mundo.rodada() and senha_no_ar(mundo) == fica
    mundo.conferir_logins()


def test_quase_tudo_fora_do_ar_nao_faz_a_rodada_voltar_para_a_senha_de_antes(mundo):
    """Troca já feita; só responde o arquivo de uma cidade parada desde antes dela, e o banco também está fora."""
    mundo.secrets(FORTE, HOJE)
    parada = mundo.ramo["c/jatai/dados.enc.json"]
    assert mundo.rodada()
    mundo.ramo["c/jatai/dados.enc.json"] = parada
    mundo.execucao()
    for s in CIDS:
        if s != "jatai":
            mundo.falha[pasta(s)[:-5] + "dados.enc.json"] = Resposta(503, "fora")
    mundo.banco.fora = True
    assert mundo.rodada() is False and senha_no_ar(mundo) == FORTE


def test_depois_de_gravar_com_a_nova_a_execucao_nao_volta(mundo):
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada(publica=False)   # gravou, mas a publicação falhou: no ar ainda é a de antes
    mundo.banco.fora = True
    mundo.t += coletor.ENVIO_SEG   # a confirmação de antes já venceu: a rodada pergunta de novo e o banco não responde
    assert mundo.rodada() and senha_no_ar(mundo) == FORTE
    mundo.conferir_logins()


def test_uma_cidade_parada_desde_a_troca_nao_muda_a_decisao(mundo):
    mundo.secrets(FORTE, HOJE)
    mundo.inlog["jatai"] = None
    assert mundo.rodada()
    mundo.execucao()
    mundo.banco.fora = True
    assert mundo.rodada()
    assert senha_no_ar(mundo, "jatai") == HOJE and {senha_no_ar(mundo, s) for s in CIDS if s != "jatai"} == {FORTE}
    mundo.conferir_logins()


def test_a_decisao_guarda_so_qual_secret_vale(mundo):
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada()
    cache = mundo.area / "coletor" / "cache"
    assert json.loads((cache / "decisao.json").read_text()) == {"s": "nova"}
    tudo = "".join(p.read_text() for p in cache.rglob("*") if p.is_file())
    for x in (FORTE, HOJE, TOKEN, chave("hist", "jatai", FORTE), chave("painel", "jatai", FORTE)):
        assert x not in tudo


def test_sem_a_senha_anterior_o_publicado_e_conferido_uma_vez_por_execucao(mundo, monkeypatch):
    assert mundo.rodada()
    vistos, get = [], mundo.get
    monkeypatch.setattr(coletor.requests, "get", lambda url, **k: vistos.append(url) or get(url, **k))
    assert mundo.rodada() and not [u for u in vistos if "dados.enc.json" in u]


# ================================================================ regravação até o fim
def ate_terminar(m, rodadas_por_execucao, limite=60, em_cada=None):
    """Execuções seguidas, cada uma com cache vazio, até o banco não ter mais chave anterior."""
    feitas = 0
    while m.banco.com_anterior() or 2 in m.ks():
        m.execucao()
        for _ in range(rodadas_por_execucao):
            feitas += 1
            assert feitas <= limite, (m.banco.com_anterior(), m.ks().count(2))
            assert m.rodada()
            m.conferir_logins()
            if em_cada:
                em_cada(feitas)
    return feitas


def test_ciclo_completo_com_supabase_fora_execucoes_seguidas_e_volta(mundo, monkeypatch, capsys):
    dias = [ha(n) for n in range(2, 32)]   # ontem ainda está aberto
    mundo.semear(HOJE, dias)
    for s in CIDS:
        mundo.ramo[pasta(s) + "index.json"]["dias"][ha(1)] = marca(s="parcial", v=17.0, ph="x", pd=1, n=1)
        mundo.ramo[pasta(s) + ha(1) + ".enc.json"] = mundo.fechar(dia_de(ha(1)), chave("painel", s, HOJE))
    assert mundo.rodada() and set(mundo.ks()) == {2}
    antes = {s: set(mundo.indice(s)) for s in CIDS}

    # ida: o banco está fora na primeira rodada e volta na segunda, na mesma execução
    mundo.secrets(FORTE, HOJE)
    mundo.banco.fora = True
    assert mundo.rodada() and set(mundo.ks()) == {2}
    mundo.conferir_logins()
    mundo.banco.fora = False
    assert mundo.rodada() and mundo.ks().count(3)
    mundo.conferir_logins()
    assert mundo.ks().count(2) > 0   # não coube tudo: a execução acaba no meio
    capsys.readouterr()
    ate_terminar(mundo, 4)
    assert set(mundo.ks()) == {3} and mundo.banco.com_anterior() == []
    assert {x for c in mundo.banco.cargas for x in c.get("prontas") or []} == set(CIDS) | {"_outras"}
    assert {s: set(mundo.indice(s)) for s in CIDS} == antes
    assert all(mundo.indice(s)[ha(1)]["s"] == "final" for s in CIDS)   # ontem fechou durante o processo
    for s in CIDS:   # e nada do que está no ar abre com o que saiu da senha de antes
        for arq in [pasta(s)[:-5] + "dados.enc.json", "c/%s/ruas.enc.json" % s, "c/%s/conclusao.enc.json" % s] + [
                pasta(s) + d + ".enc.json" for d in mundo.indice(s)]:
            assert mundo.abre(arq, chave("painel", s, HOJE), HOJE) is None
        assert mundo.abre("c/%s/ruas.enc.json" % s, chave("painel", s, FORTE))["ruas"]["Rua 1|Centro"] == (65 if s == "ariquemes" else 5)   # Ariquemes: 1 h a mais, uma vez só (hora de Brasília)
        assert ha(150) in mundo.abre("c/%s/conclusao.enc.json" % s, chave("hist", s, FORTE))["d"]
    assert "c/alertas.enc.json" not in mundo.ramo
    ultimas = [x for x in capsys.readouterr().out.splitlines() if x.startswith("senha nova")]
    assert mundo.rodada()
    fim = [x for x in capsys.readouterr().out.splitlines() if x.startswith("senha nova")][0]
    assert ultimas and "0 falhas, faltam 0 · dias com a chave do histórico: %d · por conferir: 0" % len(mundo.ks()) in fim

    # volta, com os secrets invertidos e o banco fora no começo: vale a senha geral; os logins esperam o banco voltar
    mundo.secrets(HOJE, FORTE)
    mundo.banco.fora = True
    assert mundo.rodada() and senha_no_ar(mundo) == HOJE
    mundo.banco.fora = False
    for _ in range(40):
        if 3 not in mundo.ks():
            break
        mundo.execucao()
        for _ in range(3):
            assert mundo.rodada()
            mundo.conferir_logins()
    assert set(mundo.ks()) == {2}
    for s in CIDS:
        assert all(mundo.abre(pasta(s) + d + ".enc.json", chave("painel", s, HOJE)) for d in mundo.indice(s))
    assert mundo.abre("c/alertas.enc.json", HOJE)["chave"] == "chave-da-planilha"


def test_volta_no_meio_da_ida(mundo):
    mundo.semear(HOJE, [ha(n) for n in range(1, 31)])
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada() and {2, 3} == set(mundo.ks())
    mundo.secrets(HOJE, FORTE)
    for _ in range(10):
        assert mundo.rodada()
        mundo.conferir_logins()
    assert set(mundo.ks()) == {2}
    mundo.secrets(FORTE, HOJE)   # e a ida de novo, até o fim
    ate_terminar(mundo, 6)


def test_dia_ja_marcado_que_nao_esta_com_a_chave_atual_e_achado_na_conferencia(mundo):
    """O índice diz que está pronto, mas o arquivo no ar ainda é o de antes: a cidade só sai depois de ele ser trocado e publicado."""
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada()
    d = ha(3)
    mundo.ramo[pasta("jatai") + d + ".enc.json"] = mundo.fechar(dia_de(d), chave("painel", "jatai", HOJE))
    mundo.execucao()
    assert mundo.rodada(publica=False)   # a publicação falha justamente depois da regravação
    assert mundo.rodada(publica=False) and "jatai" in mundo.banco.com_anterior()
    assert mundo.rodada() and "jatai" in mundo.banco.com_anterior()
    ate_terminar(mundo, 6)
    assert mundo.abre(pasta("jatai") + d + ".enc.json", chave("hist", "jatai", FORTE))


@pytest.mark.parametrize("etapa", ["recriptografar", "conferir_regravacao"])
def test_arquivos_de_dias_presos_nao_seguram_a_rodada(mundo, monkeypatch, etapa):
    """Só os arquivos de dias aceitam o pedido e não respondem (30 s cada um), com o tempo da rodada já vencido."""
    monkeypatch.setattr(coletor, "ORCAMENTO", 0)
    gastos, presos, certo, get = [], [], getattr(coletor, etapa), mundo.get

    def mede(*a):
        t = mundo.t
        certo(*a)
        gastos.append(mundo.t - t)

    def preso(url, **k):
        if re.search(r"hist/\d", url):
            mundo.t += 30
            presos.append(url)
            raise coletor.requests.Timeout("preso")
        return get(url, **k)
    monkeypatch.setattr(coletor, etapa, mede)
    monkeypatch.setattr(coletor.requests, "get", preso)
    mundo.secrets(*((FORTE, HOJE) if etapa == "recriptografar" else (HOJE, "outra de antes")))
    assert mundo.rodada() and presos
    assert 60 <= gastos[0] <= 95
    monkeypatch.setattr(coletor.requests, "get", get)   # a rede volta: a troca vai até o fim
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada()
    ate_terminar(mundo, 6)


@pytest.mark.parametrize("etapa", ["regravação", "conferência"])
def test_os_mesmos_arquivos_presos_em_toda_rodada_nao_param_a_troca(mundo, monkeypatch, etapa):
    """Dois dias de uma cidade nunca respondem: eles vão para o fim da fila e os outros seguem."""
    mundo.secrets(FORTE, HOJE)
    if etapa == "conferência":   # tudo regravado, e o banco ainda com a chave anterior: outra execução confere de novo
        ate_terminar(mundo, 6)
        mundo.banco.antes = {(s, "painel"): [chave("painel", s, HOJE)] for s in CIDS}
        mundo.execucao()
    monkeypatch.setattr(coletor, "ORCAMENTO", 0)
    monkeypatch.setattr(coletor, "CONFERE_CHAVE_SEG", 0)
    slug = next(s for s in coletor.CIDADES if s in CIDS)
    ruins, get = [pasta(slug) + ha(n) + ".enc.json" for n in (2, 3)], mundo.get

    def preso(url, **k):
        if any("/dados/" + r in url for r in ruins):
            mundo.t += 30
            raise coletor.requests.Timeout("preso")
        return get(url, **k)
    monkeypatch.setattr(coletor.requests, "get", preso)
    for _ in range(12):
        assert mundo.rodada()
    if etapa == "regravação":
        assert {(s, d) for s in CIDS for d, v in mundo.indice(s).items() if v.get("k") != 3} == {(slug, ha(2)), (slug, ha(3))}
    assert mundo.banco.com_anterior() == [slug]
    monkeypatch.setattr(coletor.requests, "get", get)
    ate_terminar(mundo, 6)


def test_publicacao_que_falha_no_fim_nao_deixa_cidade_pronta(mundo):
    mundo.secrets(FORTE, HOJE)
    for _ in range(4):
        assert mundo.rodada(publica=False)
    assert all(not c["prontas"] for c in mundo.banco.cargas) and len(mundo.banco.com_anterior()) == 13
    assert mundo.rodada() and mundo.rodada() and mundo.rodada()
    mundo.conferir_logins()
    assert mundo.banco.com_anterior() == []


def test_dias_regravados_e_ainda_nao_publicados_nao_deixam_cidade_pronta(mundo):
    """O painel já saiu com a chave nova; as publicações seguintes, com os últimos dias, falharam."""
    mundo.semear(HOJE, [ha(n) for n in range(1, 31)])
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada()
    faltam = {s for s in CIDS if any(v["k"] == 2 for v in mundo.indice(s).values())}
    assert faltam
    for _ in range(8):
        assert mundo.rodada(publica=False)
    assert not faltam & {x for c in mundo.banco.cargas for x in c["prontas"]} and faltam <= set(mundo.banco.com_anterior())
    ate_terminar(mundo, 8)


def test_o_dia_que_o_fundo_refez_durante_a_regravacao_fica_com_o_conteudo_novo(mundo, monkeypatch):
    """O fundo grava o dia entre a leitura do publicado e a trava."""
    mundo.secrets(FORTE, HOJE)
    mundo.processo()
    coletor._RODADA["s"] = "nova"
    coletor.usar_cidade("jatai")
    idx, certo = coletor.indice_hist(), coletor.publicado

    def e_o_fundo_grava(caminho, *a, **k):
        r = certo(caminho, *a, **k)
        outro = coletor.indice_hist()
        coletor.guardar_dia(dia_de(ha(3), 71), "final", outro)
        coletor.salvar_indice(outro, ha(0), meus={ha(3)})
        return r
    monkeypatch.setattr(coletor, "publicado", e_o_fundo_grava)
    coletor.regravar_dia("jatai", ha(3), idx, {})
    assert coletor.abrir_dia(ha(3))["S"][0]["pct"] == 71 and coletor.indice_hist()["dias"][ha(3)]["m"] == 71


def test_a_marca_que_o_fundo_pos_no_indice_nao_se_perde_na_juncao(mundo):
    mundo.secrets(FORTE, HOJE)
    mundo.processo()
    coletor.usar_cidade("jatai")
    coleta, d = coletor.indice_hist(), ha(3)
    coletor.salvar_indice(coleta, ha(0))
    fundo = coletor.indice_hist()
    coletor.marcar_chave(fundo["dias"][d])
    coletor.salvar_indice(fundo, ha(0), meus={d})
    assert coleta["dias"][d]["k"] == 2
    coletor.salvar_indice(coleta, ha(0))   # a coleta leu o índice antes
    assert coletor.indice_hist()["dias"][d]["k"] == 3


@pytest.mark.parametrize("arquivo", ["dados", "ruas", "conclusao", "alertas"])
def test_cidade_com_um_arquivo_por_regravar_nao_fica_pronta(mundo, monkeypatch, arquivo):
    """O arquivo continua no ar com a chave de antes (por exemplo, a cidade não coleta mais)."""
    caminho = "c/jatai/%s.enc.json" % arquivo
    velho = mundo.ramo[caminho]
    mundo.secrets(FORTE, HOJE)
    for _ in range(5):
        assert mundo.rodada()
        mundo.ramo[caminho] = velho
    assert mundo.banco.com_anterior() == ["jatai"]
    assert mundo.rodada() and mundo.rodada() and mundo.banco.com_anterior() == []


def test_cidade_que_falha_hoje_passa_as_bases_para_a_chave_nova_na_mesma_rodada(mundo):
    mundo.secrets(FORTE, HOJE)
    mundo.inlog["jatai"] = None
    assert mundo.rodada()
    assert mundo.abre("c/jatai/ruas.enc.json", chave("painel", "jatai", FORTE))["ruas"] == {"Rua 1|Centro": 5}
    assert ha(150) in mundo.abre("c/jatai/conclusao.enc.json", chave("hist", "jatai", FORTE))["d"]


def test_o_envio_das_prontas_se_repete_ate_o_banco_confirmar(mundo):
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada() and mundo.rodada()
    mundo.banco.fora = True
    n = len(mundo.banco.cargas)
    assert mundo.rodada() and mundo.rodada()
    assert all(c["prontas"] for c in mundo.banco.cargas[n:]) and len(mundo.banco.cargas) == n + 2 and mundo.banco.com_anterior()
    mundo.banco.fora = False
    assert mundo.rodada() and mundo.rodada() and mundo.banco.com_anterior() == []
    n = len(mundo.banco.cargas)
    assert mundo.rodada() and len(mundo.banco.cargas) == n   # confirmado: não repete


def test_cidade_que_ja_saiu_nao_e_conferida_de_novo(mundo, monkeypatch):
    mundo.secrets(FORTE, HOJE)
    for _ in range(5):
        assert mundo.rodada()
    assert mundo.banco.com_anterior() == []
    mundo.execucao()
    vistos, get = [], mundo.get
    monkeypatch.setattr(coletor.requests, "get", lambda url, **k: vistos.append(url) or get(url, **k))
    assert mundo.rodada() and mundo.rodada() and not [u for u in vistos if re.search(r"hist/\d", u)]


def test_troca_entre_duas_senhas_fortes(mundo):
    """A marca k é a mesma nas duas: é a conferência que acha os dias por regravar."""
    mundo.secrets(FORTE, HOJE)
    for _ in range(5):
        assert mundo.rodada()
    mundo.secrets(OUTRA_FORTE, FORTE)
    assert mundo.rodada()
    ate_terminar(mundo, 6)
    for s in CIDS:
        assert all(mundo.abre(pasta(s) + d + ".enc.json", chave("hist", s, OUTRA_FORTE)) for d in mundo.indice(s))


def test_execucao_que_cai_no_meio_da_regravacao_continua_na_seguinte(mundo, monkeypatch):
    """O processo para entre um dia e outro: o que ficou no disco vale, e nada fica com a marca errada."""
    mundo.secrets(FORTE, HOJE)
    certo, vezes = coletor.regravar_dia, []

    def cai(*a, **k):
        vezes.append(1)
        if len(vezes) == 30:
            raise KeyboardInterrupt
        return certo(*a, **k)
    monkeypatch.setattr(coletor, "regravar_dia", cai)
    with pytest.raises(KeyboardInterrupt):
        mundo.rodada()
    mundo.publicar()
    mundo.conferir_logins()
    assert 0 < mundo.ks().count(3) < len(mundo.ks())
    ate_terminar(mundo, 5)


# ------------------------------------------------ arquivo que nenhuma chave abre
RUIM = (pasta("jatai") + ha(4) + ".enc.json", ha(4))


def test_arquivo_estragado_sai_da_conta_na_quinta_execucao(mundo, capsys):
    mundo.ramo[RUIM[0]] = estragado = mundo.fechar({"x": 1}, "ninguem sabe")
    mundo.secrets(FORTE, HOJE)
    for n in range(1, 6):
        mundo.execucao()
        capsys.readouterr()
        for _ in range(3):
            assert mundo.rodada()
        v = mundo.indice("jatai")[RUIM[1]]
        assert v["kf"] == n and bool(v.get("kx")) == (n == 5)   # uma por execução, mesmo com três rodadas
        ultima = [x for x in capsys.readouterr().out.splitlines() if x.startswith("senha nova")][-1]
        assert ("0 falhas, faltam 0" in ultima) == (n == 5) and RUIM[1] not in ultima
        assert ("jatai" in mundo.banco.com_anterior()) == (n < 5) or n == 5
    for _ in range(3):
        assert mundo.rodada()
    assert mundo.banco.com_anterior() == [] and mundo.ramo[RUIM[0]] == estragado   # o arquivo fica


@pytest.mark.parametrize("resposta", [Resposta(404, "404: Not Found"), Resposta(429, "muitos"), Resposta(503, "fora"), Resposta(200, "<html>"),
                                      coletor.requests.ConnectionError("rede")])
def test_falha_da_rede_nao_conta_como_arquivo_estragado(mundo, resposta):
    mundo.falha[RUIM[0]] = resposta
    mundo.secrets(FORTE, HOJE)
    for _ in range(2):
        mundo.execucao()
        assert mundo.rodada()
    assert not {"kf", "kx"} & set(mundo.indice("jatai")[RUIM[1]])
    mundo.falha.clear()
    ate_terminar(mundo, 5)


@pytest.mark.parametrize("como", ["abre depois", "refeito"])
def test_a_marca_sai_se_o_dia_abrir_ou_for_refeito(mundo, como):
    certo, mundo.ramo[RUIM[0]] = mundo.ramo[RUIM[0]], mundo.fechar({"x": 1}, "ninguem sabe")
    mundo.secrets(FORTE, HOJE)
    for _ in range(5):
        mundo.execucao()
        assert mundo.rodada()
    assert mundo.indice("jatai")[RUIM[1]]["kx"] == 1
    if como == "refeito":
        mundo.indice("jatai")[RUIM[1]]["rf"] = 1
    else:
        mundo.ramo[RUIM[0]] = certo
    mundo.execucao()
    assert mundo.rodada()
    mundo.fundo()
    mundo.publicar()
    v = mundo.indice("jatai")[RUIM[1]]
    assert not {"kf", "kx"} & set(v) and v["k"] == 3
    assert mundo.abre(RUIM[0], chave("hist", "jatai", FORTE))["dia"] == RUIM[1]
    for _ in range(4):
        assert mundo.rodada()
    assert mundo.banco.com_anterior() == []   # e a cidade termina ainda nesta execução


# ================================================================ processo de fundo
def marcar_refazer(m, slug="jatai", n=9):
    m.ramo[pasta(slug) + "index.json"]["dias"][ha(n)] = marca(ph="x", pd=1, rf=1, n=1)
    m.ramo[pasta(slug) + ha(n) + ".enc.json"] = m.fechar(dia_de(ha(n)), chave("painel", slug, HOJE))
    return ha(n)


def test_fundo_sem_decisao_sai_antes_da_inlog_e_nao_mexe_em_nada(mundo):
    """Execução que começa na pausa da madrugada: o fundo fica de fora até a primeira coleta decidir."""
    d = marcar_refazer(mundo)
    mundo.secrets(FORTE, HOJE)
    antes = json.dumps(mundo.ramo, sort_keys=True)
    assert [mundo.fundo() for _ in range(5)] == [1] * 5
    assert mundo.logins == 0 and mundo.montados == []
    assert [p for p in mundo.docs.rglob("*.json") if p.name != "consulta_dados.json"] == []
    assert json.dumps(mundo.ramo, sort_keys=True) == antes
    assert mundo.rodada()   # 03h50
    mundo.fundo()
    mundo.publicar()
    assert ("jatai", d) in mundo.montados and "rf" not in mundo.indice("jatai")[d] and mundo.indice("jatai")[d]["k"] == 3
    mundo.conferir_logins()


@pytest.mark.parametrize("sem", [False, True], ids=["mudou", "sumiu"])
def test_fundo_que_termina_um_dia_depois_da_mudanca_nao_grava_nem_conta_falha(mundo, sem):
    d = marcar_refazer(mundo)
    mundo.secrets(FORTE, HOJE)
    mundo.banco.fora = True
    assert mundo.rodada()
    indice = mundo.docs / pasta("jatai") / "index.json"
    visto = {}

    def no_meio():
        """Enquanto o fundo monta o dia, o banco volta e a rodada seguinte muda a decisão."""
        arq = mundo.area / "coletor" / "cache" / "decisao.json"
        arq.unlink() if sem else arq.write_text('{"s": "nova"}')
        visto["antes"] = indice.read_text()
        return 71
    mundo.inlog[("jatai", d)] = no_meio
    mundo.fundo()
    assert indice.read_text() == visto["antes"] and not (indice.parent / (d + ".enc.json")).exists()
    assert json.loads((mundo.area / "coletor" / "cache" / "refazer.json").read_text())["falhas"] == 0
    mundo.banco.fora = False
    mundo.inlog.clear()
    assert mundo.rodada() and mundo.fundo() != 1
    mundo.publicar()
    v = mundo.indice("jatai")[d]
    assert "rf" not in v and v["k"] == 3 and not {"t", "ta", "tv"} & set(v)
    mundo.conferir_logins()


def test_fundo_recusado_nos_apontamentos_nao_conta_tentativa(mundo, monkeypatch):
    d = ha(3)
    mundo.indice("jatai")[d].pop("ap")
    mundo.secrets(FORTE, HOJE)
    mundo.banco.fora = True
    assert mundo.rodada()
    linha = {"Data": {"Data": [{"MacroSetor": "JATAI - DOMICILIAR", "Setor": "1001 - TESTE"}]}}
    monkeypatch.setattr(coletor, "pegar_json", lambda s, url: linha)

    def apontamentos(*a, **k):
        (mundo.area / "coletor" / "cache" / "decisao.json").write_text('{"s": "nova"}')
        return {"1001": {"fs": "10:00"}}
    monkeypatch.setattr(coletor, "apontamentos", apontamentos)
    mundo.fundo()
    v = json.loads((mundo.docs / pasta("jatai") / "index.json").read_text())["dias"][d]
    assert "ta" not in v and "ap" not in v and v["k"] == 2


def test_apontamentos_e_pesos_gravam_com_a_chave_do_historico_e_marcam(mundo, monkeypatch):
    """Os dois caminhos que abrem um dia guardado e gravam de novo, antes de a regravação chegar nele."""
    mundo.secrets(FORTE, HOJE)
    monkeypatch.setattr(coletor, "recriptografar", lambda limite: None)
    assert mundo.rodada()
    mundo.processo()
    coletor._RODADA["s"] = "nova"
    coletor.usar_cidade("jatai")
    idx = coletor.indice_hist()
    assert idx["dias"][ha(2)]["k"] == idx["dias"][ha(3)]["k"] == 2
    coletor.regravar_pesos(ha(2), {"1001": {"kg": 55, "pv": {}}}, idx)
    coletor.salvar_indice(idx, ha(0))
    monkeypatch.setattr(coletor, "pegar_json", lambda s, url: {"Data": {"Data": [{"MacroSetor": "JATAI - DOMICILIAR", "Setor": "1001 - TESTE"}]}})
    monkeypatch.setattr(coletor, "apontamentos", lambda *a, **k: {"1001": {"fs": "10:00"}})
    coletor.complementar_apontamentos(None, ha(3), ha(0))
    mundo.publicar()
    h = chave("hist", "jatai", FORTE)
    assert mundo.abre(pasta("jatai") + ha(2) + ".enc.json", h)["S"][0]["peso"] == 55
    assert mundo.abre(pasta("jatai") + ha(3) + ".enc.json", h)["S"][0]["fs"] == "10:00"
    assert mundo.indice("jatai")[ha(2)]["k"] == mundo.indice("jatai")[ha(3)]["k"] == 3
    assert coletor.abrir_dia(ha(4))["dia"] == ha(4)   # ainda por regravar: abre pela chave de antes


# ================================================================ trava
def test_a_trava_e_reentrante_e_a_de_outra_abertura_espera(mundo):
    mundo.processo()
    coletor.usar_cidade("jatai")
    sys.modules["fcntl"].prazo = .1
    with coletor.trava_indice():
        with coletor.trava_indice():
            coletor.salvar_indice({"dias": {ha(1): marca()}}, ha(0))
        with open(os.path.join(coletor.CACHE, "indice-jatai.lock"), "w") as outro, pytest.raises(TimeoutError):   # ainda presa depois da de dentro
            sys.modules["fcntl"].flock(outro, 2)
    with open(os.path.join(coletor.CACHE, "indice-jatai.lock"), "w") as outro:
        sys.modules["fcntl"].flock(outro, 2)
    with pytest.raises(ValueError):
        with coletor.trava_indice():
            raise ValueError
    with coletor.trava_indice():   # erro no meio também solta
        pass


@pytest.fixture
def gravacoes(mundo, monkeypatch):
    """Cada gravação de um dia do histórico: quem pediu e se, naquele momento, outra abertura conseguiria a trava."""
    vistas, certo = [], coletor.criptografar

    def livre():
        with open(os.path.join(coletor.CACHE, "indice-%s.lock" % coletor.CID["slug"]), "a") as outro:
            try:
                Trava(prazo=.02).flock(outro, 2)
                return True
            except TimeoutError:
                return False

    def espia(raw, destino=None, *a, **k):
        if destino and os.path.basename(os.path.dirname(destino)) == "hist":
            f = sys._getframe(1)
            quem = f.f_back if f.f_code.co_name == "guardar_dia" else f
            vistas.append((quem.f_code.co_name, livre()))
        return certo(raw, destino, *a, **k)
    monkeypatch.setattr(coletor, "criptografar", espia)
    return vistas


def test_coleta_regravacao_e_fundo_gravam_o_dia_com_a_trava(mundo, gravacoes):
    for s in CIDS:
        mundo.indice(s).pop(ha(1))   # ontem ainda por fechar
    marcar_refazer(mundo)
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada()
    mundo.fundo()
    assert set(gravacoes) == {(quem, False) for quem in ("hoje_cidade", "main", "regravar_dia", "main_refazer")}


def test_pesos_e_apontamentos_gravam_o_dia_com_a_trava(mundo, gravacoes, monkeypatch):
    assert mundo.rodada()
    mundo.processo()
    coletor._RODADA["s"] = "nova"
    coletor.usar_cidade("jatai")
    gravacoes.clear()
    coletor.regravar_pesos(ha(2), {"1001": {"kg": 55, "pv": {}}}, coletor.indice_hist())
    monkeypatch.setattr(coletor, "pegar_json", lambda s, url: {"Data": {"Data": [{"MacroSetor": "JATAI - DOMICILIAR", "Setor": "1001 - TESTE"}]}})
    monkeypatch.setattr(coletor, "apontamentos", lambda *a, **k: {"1001": {"fs": "10:00"}})
    coletor.complementar_apontamentos(None, ha(3), ha(0))
    assert gravacoes == [("regravar_pesos", False), ("complementar_apontamentos", False)]


def filho(papel, raiz, prazo):
    """Um processo de verdade: a coleta (regrava e fecha dias) ou o fundo (refaz dias) na mesma cidade, com a mesma trava."""
    c = coletor
    c.AQUI, c.CACHE = os.path.join(raiz, "coletor"), os.path.join(raiz, "coletor", "cache")
    sys.modules["fcntl"] = Trava(prazo=20)
    c.chave_de = lambda s, sal, it: hashlib.sha256(s.encode() + sal + str(it).encode()).digest()
    c.requests.get = lambda *a, **k: 1 / 0
    if sys.platform == "win32":   # no Windows, trocar um arquivo que o outro está lendo dá erro; no Linux, não
        import builtins
        trocar, abrir = os.replace, open

        def insiste(f):
            def g(*a, **k):
                for _ in range(400):
                    try:
                        return f(*a, **k)
                    except PermissionError:
                        VERDADE.sleep(.005)
                return f(*a, **k)
            return g
        os.replace, builtins.open = insiste(trocar), insiste(abrir)
    c.CIDADES = {"jatai": c.CIDADES["jatai"]}
    c._RODADA["s"], c.FUNDO[0] = "nova", papel == "fundo"
    c.usar_cidade("jatai")
    fim = VERDADE.monotonic() + prazo
    largada = os.path.join(raiz, "ja")
    while not os.path.exists(largada):
        VERDADE.sleep(.002)
    for n in range(2, 42):
        assert VERDADE.monotonic() < fim, "passou do tempo"
        d = ha(n)
        if papel == "fundo" and n % 2:
            with c.trava_indice():
                idx = c.indice_hist()
                c.guardar_dia(dia_de(d, 71), "final", idx)
                c.salvar_indice(idx, ha(0), meus={d})
        elif papel == "coleta" and not n % 2:
            idx = c.indice_hist()
            VERDADE.sleep(.002)
            c.guardar_dia(dia_de(d, 55), "final", idx)
            c.salvar_indice(idx, ha(0))
        elif papel == "coleta":
            c.recriptografar(-1e12)
    if papel == "coleta":
        c.RECRIPTO_MIN = 1000
        c.recriptografar(-1e12)


def test_coleta_e_fundo_na_mesma_cidade_ao_mesmo_tempo(tmp_path, monkeypatch):
    """Dois processos, com limite de tempo: nenhum trava, nenhum dia se perde e cada marca confere com o arquivo."""
    (tmp_path / "coletor" / "cache").mkdir(parents=True)
    monkeypatch.setattr(coletor, "chave_de", lambda s, sal, it: hashlib.sha256(s.encode() + sal + str(it).encode()).digest())
    m = Mundo(tmp_path, monkeypatch)
    hist = tmp_path / "docs" / "c" / "jatai" / "hist"
    hist.mkdir(parents=True)
    dias = [ha(n) for n in range(2, 60)]
    (hist / "index.json").write_text(json.dumps({"dias": {d: marca(rt=1, v=17.0) for d in dias}}))
    for d in dias:
        (hist / (d + ".enc.json")).write_text(json.dumps(m.fechar(dia_de(d), chave("painel", "jatai", HOJE))))
    (tmp_path / "coletor" / "cache" / "decisao.json").write_text('{"s": "nova"}')
    env = dict(os.environ, SENHA_SITE=FORTE, SENHA_SITE_ANTIGA=HOJE, PYTHONUTF8="1")
    ps = [subprocess.Popen([sys.executable, os.path.abspath(__file__), papel, str(tmp_path)], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
          for papel in ("coleta", "fundo")]
    try:
        VERDADE.sleep(1.5)
        (tmp_path / "ja").write_text("")
        saidas = [p.communicate(timeout=60)[0].decode("utf-8", "replace") for p in ps]
    finally:
        for p in ps:
            p.poll() is None and p.kill()
    assert [p.returncode for p in ps] == [0, 0], saidas
    fim = json.loads((hist / "index.json").read_text())["dias"]
    assert sorted(fim) == sorted(dias)
    for n, d in enumerate(sorted(dias, reverse=True), 2):
        pct = 97 if n >= 42 else 71 if n % 2 else 55
        e = json.loads((hist / (d + ".enc.json")).read_text())
        assert fim[d]["k"] == 3 and json.loads(coletor.decifrar(e, [chave("hist", "jatai", FORTE)])[0])["S"][0]["pct"] == pct, (d, fim[d])
        assert n >= 42 or fim[d]["m"] == pct


# ================================================================ o que lê e grava em volta
def test_medias_conclusao_e_ruas_seguem_durante_a_troca(mundo):
    for s in CIDS:
        mundo.indice(s)[ha(5)]["mx"] = 0
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada() and mundo.rodada()
    for s in CIDS:
        assert mundo.indice(s)[ha(5)]["mx"] == coletor.MX_V and mundo.indice(s)[ha(5)]["m"] == 97
        C = mundo.abre("c/%s/conclusao.enc.json" % s, chave("hist", s, FORTE))
        assert {ha(150), ha(5)} <= set(C["d"])


def test_base_da_conclusao_abre_com_a_chave_do_historico_e_nao_com_a_do_painel(mundo):
    """Ela guarda os dias fechados de cada rota: vale para ela a mesma chave deles, também na execução seguinte."""
    mundo.secrets(FORTE, HOJE)
    for _ in range(2):
        assert mundo.rodada() and mundo.rodada()
        for s in CIDS:
            arq = "c/%s/conclusao.enc.json" % s
            assert mundo.abre(arq, chave("painel", s, FORTE), chave("painel", s, HOJE), FORTE, HOJE) is None
            assert {ha(150), ha(5)} <= set(mundo.abre(arq, chave("hist", s, FORTE))["d"])
        mundo.execucao()


def test_cidade_sem_base_da_conclusao_no_ar_tambem_fica_pronta(mundo, monkeypatch):
    monkeypatch.setattr(coletor, "base_conclusao", lambda: {"v": coletor.CONCL_V, "d": {}})
    monkeypatch.setattr(coletor, "atualizar_conclusao", lambda dia: None)
    del mundo.ramo["c/jatai/conclusao.enc.json"]
    for s in CIDS:
        if s != "jatai":
            mundo.ramo["c/%s/conclusao.enc.json" % s] = mundo.fechar({"v": coletor.CONCL_V, "d": {}}, chave("hist", s, FORTE))
    mundo.secrets(FORTE, HOJE)
    for _ in range(5):
        assert mundo.rodada()
    assert mundo.banco.com_anterior() == []


@pytest.mark.parametrize("resposta", [Resposta(503, "fora"), Resposta(200, "<html>"), coletor.requests.ConnectionError("rede")])
def test_base_da_conclusao_que_nao_abriu_agora_nao_e_trocada(mundo, resposta):
    mundo.falha["c/jatai/conclusao.enc.json"] = resposta
    antes = mundo.ramo["c/jatai/conclusao.enc.json"]
    assert mundo.rodada() and mundo.ramo["c/jatai/conclusao.enc.json"] == antes
    mundo.falha.clear()
    assert mundo.rodada() and ha(150) in mundo.abre("c/jatai/conclusao.enc.json", chave("painel", "jatai", HOJE))["d"]


def test_locais_dos_alarmes_vem_dos_arquivos_de_cada_cidade(mundo):
    com = lambda k, nome: dict(ALERTAS, veic=[["C", "P", ""]], A=[[k, 1000, 0, 1, 0, "", -16.6, -49.2, 0]], locais=[nome])
    mundo.ramo["c/jatai/alertas.enc.json"] = mundo.fechar(com(7, "Rua A"), chave("alertas", "jatai", HOJE))
    mundo.ramo["c/_outras/alertas.enc.json"] = mundo.fechar(com(8, "Rua B"), chave("alertas", "_outras", FORTE))
    mundo.falha["c/luziania/alertas.enc.json"] = Resposta(503, "fora")
    del mundo.ramo["c/alertas.enc.json"]
    mundo.secrets(FORTE, HOJE)
    mundo.processo()
    assert coletor.locais_publicados() == {"7": [-16.6, -49.2, "Rua A"], "8": [-16.6, -49.2, "Rua B"]}


def test_arquivo_geral_de_alertas_sai_com_a_senha_forte_e_volta_com_a_comum(mundo):
    marca_ = mundo.area / "coletor" / "cache" / "sem_alertas_gerais"
    geral = mundo.docs / "c" / "alertas.enc.json"
    mundo.secrets(FORTE, HOJE)
    mundo.banco.fora = True
    assert mundo.rodada() and geral.exists() and not marca_.exists()
    mundo.banco.fora = False
    assert mundo.rodada() and not geral.exists() and marca_.exists() and "c/alertas.enc.json" not in mundo.ramo
    mundo.secrets(HOJE, FORTE)
    assert mundo.rodada() and not marca_.exists() and mundo.abre("c/alertas.enc.json", HOJE)["url"] == "https://planilha"


def test_nada_do_que_vai_para_o_ar_mostra_chave_ou_token(mundo, capsys):
    mundo.secrets(FORTE, HOJE)
    assert mundo.rodada() and mundo.rodada()
    tudo = json.dumps(mundo.ramo) + capsys.readouterr().out
    for x in [FORTE, HOJE, TOKEN, "chave-da-planilha"] + [chave(f, s, m) for f in ("painel", "alertas", "hist") for s in CIDS for m in (FORTE, HOJE)]:
        assert x not in tudo
        assert hashlib.sha256(x.encode()).hexdigest()[:12] not in tudo


if __name__ == "__main__":   # os dois processos de test_coleta_e_fundo_na_mesma_cidade_ao_mesmo_tempo
    filho(sys.argv[1], sys.argv[2], 45)
