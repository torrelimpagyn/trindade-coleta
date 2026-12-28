"""A função publicar() do workflow da Coleta, rodada de verdade contra um repositório local: nunca some com o histórico."""
import datetime as dt
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys

import pytest

YML = os.path.join(os.path.dirname(__file__), "..", ".github", "workflows", "coleta.yml")


def ha(n):
    """O dia de n dias atrás."""
    return (dt.date.today() - dt.timedelta(days=n)).isoformat()


HOJE, DIAS, VELHOS = ha(0), [ha(n) for n in range(23, 0, -1)], [ha(n) for n in range(412, 400, -1)]   # VELHOS: 12 dias que passaram dos 400 guardados


def bash():
    if sys.platform != "win32":
        return "bash"
    p = pathlib.Path(shutil.which("git"))   # no Windows, o bash que vem com o Git (o do System32 é o WSL)
    return next(str(d / "bin" / "bash.exe") for d in p.parents if (d / "bin" / "bash.exe").exists())


def curto(p):
    """Caminho sem espaços: o workflow roda no Linux e não põe aspas em /tmp/pub."""
    if sys.platform != "win32":
        return p.as_posix()
    import ctypes
    b = ctypes.create_unicode_buffer(400)
    assert ctypes.windll.kernel32.GetShortPathNameW(str(p), b, 400) and " " not in b.value
    return b.value.replace("\\", "/")


def funcao():
    """O texto de publicar() como está no workflow."""
    m = re.search(r"^ {10}publicar\(\) \{\n.*?^ {10}\}\n", open(YML, encoding="utf-8").read(), re.S | re.M)
    return re.sub(r"^ {10}", "", m.group(0), flags=re.M)


def git(onde, *a):
    r = subprocess.run(("git", "-C", str(onde), "-c", "user.name=t", "-c", "user.email=t@t") + a, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()


def gravar(raiz, slug, dias, arquivos, texto):
    hist = raiz / ("hist" if slug == "trindade" else "c/%s/hist" % slug)
    hist.mkdir(parents=True, exist_ok=True)
    (hist / "index.json").write_text(json.dumps({"dias": {d: {"s": "final"} for d in dias}}))
    for d in arquivos:
        (hist / (d + ".enc.json")).write_text(texto)


@pytest.fixture(scope="module")
def modelo(tmp_path_factory):
    """github.git com 23 dias em Trindade e em Jandira, e a máquina da coleta com o dia de hoje."""
    tmp_path = tmp_path_factory.mktemp("modelo")
    antes, ws = tmp_path / "antes", tmp_path / "ws"
    for slug in ("trindade", "jandira"):
        gravar(antes, slug, DIAS, DIAS, "publicado antes")
        gravar(ws / "docs", slug, DIAS + [HOJE], [HOJE], "de agora")
    (antes / "dados.enc.json").write_text("antes")
    (ws / "docs" / "dados.enc.json").write_text("agora")
    git(tmp_path, "init", "-q", "-b", "dados", "antes")
    git(antes, "add", ".")
    git(antes, "commit", "-qm", "dados")
    git(tmp_path, "clone", "-q", "--bare", "antes", "github.git")
    return tmp_path


@pytest.fixture
def mundo(modelo, tmp_path):
    """Uma cópia do modelo para cada teste."""
    return pathlib.Path(shutil.copytree(modelo, tmp_path / "mundo"))


def publicar(mundo, antes=""):
    aqui = curto(mundo)
    texto = funcao().replace("/tmp/pub", aqui + "/pub")
    texto, n = re.subn(r"https://x-access-token:\$\{GH_TOKEN\}@github\.com/\$\{GITHUB_REPOSITORY\}\.git", aqui + "/github.git", texto)
    assert n == 2
    roteiro = 'python3() { "%s" "$@"; }\n%s\n%s\ncd "$GITHUB_WORKSPACE"\npublicar || { echo "falha ao publicar"; exit 7; }\n' % (
        sys.executable.replace("\\", "/"), antes, texto)
    r = subprocess.run([bash(), "-e", "-c", roteiro], capture_output=True, text=True, encoding="utf-8",
                       env=dict(os.environ, GITHUB_WORKSPACE=aqui + "/ws"))
    return r, git(mundo / "github.git", "ls-tree", "-r", "--name-only", "dados").split("\n")


def dias(arvore, onde):
    return [p[len(onde):-len(".enc.json")] for p in arvore if p.startswith(onde) and p.endswith(".enc.json")]


def test_rodada_normal_junta_o_dia_novo_ao_que_ja_estava(mundo):
    r, arvore = publicar(mundo)
    assert r.returncode == 0, r.stderr
    assert dias(arvore, "hist/") == DIAS + [HOJE] and dias(arvore, "c/jandira/hist/") == DIAS + [HOJE]
    assert git(mundo / "github.git", "show", "dados:dados.enc.json") == "agora"


def test_dias_que_passaram_dos_400_saem_da_publicacao_mesmo_que_sejam_muitos(mundo):
    gravar(mundo / "antes", "jandira", DIAS, VELHOS, "publicado antes")   # 12 de uma vez: a coleta ficou parada e venceram juntos
    git(mundo / "antes", "add", ".")
    git(mundo / "antes", "commit", "-qm", "dados")
    git(mundo / "antes", "push", "-q", str(mundo / "github.git"), "dados")
    r, arvore = publicar(mundo)
    assert r.returncode == 0, r.stderr
    assert dias(arvore, "c/jandira/hist/") == DIAS + [HOJE] and "falha" not in r.stdout


def test_poucos_dias_recentes_fora_do_indice_nao_saem(mundo):
    gravar(mundo / "ws" / "docs", "jandira", DIAS[10:] + [HOJE], [], "")
    r, arvore = publicar(mundo)
    assert r.returncode == 0, r.stderr
    assert dias(arvore, "c/jandira/hist/") == DIAS + [HOJE]
    assert "falha" in r.stdout


def test_dia_recente_fora_do_indice_segura_so_a_propria_cidade(mundo):
    gravar(mundo / "antes", "trindade", DIAS, VELHOS[:1], "publicado antes")
    gravar(mundo / "antes", "jandira", DIAS, VELHOS[:1], "publicado antes")
    git(mundo / "antes", "add", ".")
    git(mundo / "antes", "commit", "-qm", "dados")
    git(mundo / "antes", "push", "-q", str(mundo / "github.git"), "dados")
    gravar(mundo / "ws" / "docs", "jandira", DIAS[1:] + [HOJE], [], "")
    r, arvore = publicar(mundo)
    assert r.returncode == 0, r.stderr
    assert dias(arvore, "hist/") == DIAS + [HOJE]
    assert dias(arvore, "c/jandira/hist/") == VELHOS[:1] + DIAS + [HOJE] and r.stdout.count("falha") == 1


def test_indice_que_encolheu_nao_apaga_os_arquivos(mundo):
    gravar(mundo / "ws" / "docs", "jandira", [DIAS[6], HOJE], [], "")
    r, arvore = publicar(mundo)
    assert r.returncode == 0, r.stderr
    assert dias(arvore, "c/jandira/hist/") == DIAS + [HOJE]
    assert "falha" in r.stdout


def test_sem_baixar_o_que_esta_publicado_nao_publica(mundo):
    antes = git(mundo / "github.git", "rev-parse", "dados")
    r, arvore = publicar(mundo, 'git() { if [ "$1" = clone ]; then return 128; fi; command git "$@"; }')
    assert r.returncode == 7 and "falha ao publicar" in r.stdout
    assert git(mundo / "github.git", "rev-parse", "dados") == antes and dias(arvore, "hist/") == DIAS


def no_ramo(mundo, *nomes):
    """Põe arquivos em c/ no ramo dados."""
    for n in nomes:
        (mundo / "antes" / "c" / n).write_text("publicado antes")
    git(mundo / "antes", "add", ".")
    git(mundo / "antes", "commit", "-qm", "dados")
    git(mundo / "antes", "push", "-q", str(mundo / "github.git"), "dados")


def test_arquivos_que_nao_existem_mais_saem_do_ramo(mundo):
    no_ramo(mundo, "usuarios.json", "pedidos.json")
    (mundo / "ws" / "docs" / "c" / "usuarios.json").write_text("{}")   # escrito por um coletor de antes
    r, arvore = publicar(mundo)
    assert r.returncode == 0, r.stderr
    assert not {"c/usuarios.json", "c/pedidos.json"} & set(arvore) and "c/jandira/hist/index.json" in arvore


@pytest.mark.parametrize("marca", [False, True])
def test_arquivo_geral_de_alertas_so_sai_do_ramo_com_a_marca_do_coletor(mundo, marca):
    """A falta do arquivo nesta máquina não basta: os alertas podem só ter falhado nesta rodada."""
    no_ramo(mundo, "alertas.enc.json")
    if marca:
        (mundo / "ws" / "coletor" / "cache").mkdir(parents=True)
        (mundo / "ws" / "coletor" / "cache" / "sem_alertas_gerais").write_text("{}")
    r, arvore = publicar(mundo)
    assert r.returncode == 0, r.stderr
    assert ("c/alertas.enc.json" in arvore) is not marca and dias(arvore, "hist/") == DIAS + [HOJE]


@pytest.mark.parametrize("marca", [False, True])
def test_arquivo_de_dia_sem_coleta_so_sai_do_ramo_com_a_marca_do_coletor(mundo, marca):
    """O índice fechou o dia como "vazio", e o arquivo parcial dele ficou no ramo. Dia que não pôde ser lido ("e") fica."""
    for raiz in (mundo / "antes", mundo / "ws" / "docs"):
        for hist in ("hist", "c/jandira/hist"):
            ix = raiz / hist / "index.json"
            idx = json.loads(ix.read_text())
            idx["dias"].update({DIAS[3]: {"s": "vazio"}, DIAS[4]: {"s": "vazio", "e": "INLOG fora"}, DIAS[5]: "final", DIAS[6]: {"s": "parcial"}, DIAS[7]: "vazio"})
            ix.write_text(json.dumps(idx))
    no_ramo(mundo)
    if marca:
        (mundo / "ws" / "coletor" / "cache").mkdir(parents=True)
        (mundo / "ws" / "coletor" / "cache" / "sem_alertas_gerais").write_text("{}")
    r, arvore = publicar(mundo)
    assert r.returncode == 0, r.stderr
    ficam = [d for d in DIAS + [HOJE] if not marca or d not in (DIAS[3], DIAS[7])]
    assert dias(arvore, "hist/") == ficam and dias(arvore, "c/jandira/hist/") == ficam and "falha" not in r.stdout


# ------------------------------------------------ o resto do workflow
def passos():
    yaml = pytest.importorskip("yaml")
    return yaml.safe_load(open(YML, encoding="utf-8"))["jobs"]["coletar"]


def test_secrets_so_nos_passos_que_rodam_o_coletor():
    job = passos()
    assert "secrets." not in json.dumps(job.get("env") or {})
    for p in job["steps"]:
        tem, roda = "secrets." in json.dumps(p), "coletor/coletor.py" in p.get("run", "")
        assert tem == roda, p.get("name") or p.get("uses")
    envs = [{k: v for k, v in p["env"].items() if k not in ("GH_TOKEN", "PRIMEIRA")} for p in job["steps"] if "coletor/coletor.py" in p.get("run", "")]
    assert len(envs) == 2 and envs[0] == envs[1]
    assert set(envs[0]) == {"INLOG_USUARIO", "INLOG_SENHA", "SENHA_SITE", "SENHA_SITE_ANTIGA", "LOG_DETALHADO", "ALERTAS_URL", "ALERTAS_CHAVE",
                            "SUPABASE_URL", "TOKEN_COLETOR"}


def test_primeira_coleta_que_para_nao_publica(tmp_path):
    """Com o secret errado, a coleta para antes de gravar: o que está no ar fica como está."""
    primeira, laco = [p for p in passos()["steps"] if "coletor/coletor.py" in p.get("run", "")]
    assert primeira["id"] == "primeira" and laco["env"]["PRIMEIRA"] == "${{ steps.primeira.outputs.ok }}"
    linha = next(x.strip() for x in laco["run"].split("\n") if x.strip().startswith("[") and "publicar ||" in x)
    for ok, saida in (("1", "publicou"), ("", "")):
        r = subprocess.run([bash(), "-e", "-c", "publicar() { echo publicou; }\n" + linha], capture_output=True, text=True, env=dict(os.environ, PRIMEIRA=ok))
        assert (r.returncode, r.stdout.strip()) == (0, saida)
    for codigo, saida in ((0, "ok=1"), (1, "")):
        (tmp_path / "saida").write_text("")
        r = subprocess.run([bash(), "-e", "-c", "python() { return %d; }\n%s" % (codigo, primeira["run"])], capture_output=True, text=True,
                           env=dict(os.environ, GITHUB_OUTPUT=curto(tmp_path / "saida")))
        assert r.returncode == 0 and (tmp_path / "saida").read_text().strip() == saida
