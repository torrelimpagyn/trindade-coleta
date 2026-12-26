"""O arquivo público c/usuarios.json sai sempre vazio: os logins são criados na tela Configurações do sistema."""
import hashlib
import hmac
import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "coletor"))
import coletor  # noqa: E402

SENHA = "senha-de-teste-do-site"
LINHAS = "ana;SenhaLongaDaAna1;Anápolis\ntorre;SenhaLongaDaTorre;*"


@pytest.fixture
def arq(tmp_path, monkeypatch):
    destino = tmp_path / "docs" / "c" / "usuarios.json"
    monkeypatch.setattr(coletor, "USUARIOS_ARQ", str(destino))
    monkeypatch.setattr(coletor, "CACHE", str(tmp_path / "cache"))
    monkeypatch.setenv("SENHA_SITE", SENHA)
    monkeypatch.delenv("USUARIOS", raising=False)

    def sem_rede(*a, **k):
        raise AssertionError("usuarios() não deve acessar a rede")

    monkeypatch.setattr(coletor.requests, "get", sem_rede)
    return destino


def test_publica_lista_vazia_sem_assinatura(arq):
    coletor.usuarios()
    assert json.loads(arq.read_text()) == {"v": 1, "u": {}}


def test_ignora_o_secret_usuarios(arq, monkeypatch):
    monkeypatch.setenv("USUARIOS", LINHAS)
    coletor.usuarios()
    assert json.loads(arq.read_text()) == {"v": 1, "u": {}}


def test_substitui_arquivo_antigo_com_assinatura(arq):
    antigo = hmac.new(SENHA.encode(), b"usuarios-v1|", hashlib.sha256).hexdigest()[:32]
    arq.parent.mkdir(parents=True)
    arq.write_text(json.dumps({"v": 1, "sig": antigo, "u": {}}))
    coletor.usuarios()
    assert json.loads(arq.read_text()) == {"v": 1, "u": {}}


def test_grava_mesmo_sem_senha_do_site(arq, monkeypatch):
    monkeypatch.delenv("SENHA_SITE")
    coletor.usuarios()
    assert json.loads(arq.read_text()) == {"v": 1, "u": {}}


def test_nada_derivado_da_senha_vai_para_o_arquivo(arq, monkeypatch):
    monkeypatch.setenv("USUARIOS", LINHAS)
    coletor.usuarios()
    texto = arq.read_text()
    for trecho in (SENHA, "sig", "SenhaLonga", "dados", "sal"):
        assert trecho not in texto


def test_nao_escreve_no_log_publico(arq, monkeypatch, capsys):
    monkeypatch.setenv("USUARIOS", LINHAS + "\nlinha errada")
    coletor.usuarios()
    assert capsys.readouterr().out == ""


def test_caminho_do_arquivo_publicado():
    caminho = os.path.normpath(os.path.join(os.path.dirname(coletor.__file__), "..", "docs", "c", "usuarios.json"))
    assert os.path.normpath(os.path.abspath(coletor.USUARIOS_ARQ)) == os.path.abspath(caminho)
