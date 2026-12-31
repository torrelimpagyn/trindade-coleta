"""Coleta os dados do dia das cidades na INLOG e gera docs/dados.enc.json (Trindade) e docs/c/<cidade>/dados.enc.json (criptografados).

Variáveis de ambiente (cadastradas em Settings > Secrets and variables > Actions):
  INLOG_USUARIO, INLOG_SENHA  -> login da INLOG
  SENHA_SITE                  -> senha do site: dela saem as chaves de leitura de cada cidade e função. No formato novo,
                                o histórico tem chave própria e não há arquivo geral dos alertas
  SENHA_SITE_ANTIGA (opcional) -> só na troca da senha do site: a de antes, até o histórico ser regravado (apague depois)
  LOG_DETALHADO (variável, opcional) = 1 -> log com detalhes de setores e caminhões (o log do GitHub é público)
  ALERTAS_URL, ALERTAS_CHAVE (opcionais) -> endereço e chave da planilha Google das tratativas dos alertas (vão
                                criptografados com a senha do site no arquivo dos alertas; sem eles o painel pede no aparelho)
  SUPABASE_URL (variável), TOKEN_COLETOR (opcionais) -> serviço de login: recebe as chaves de leitura de cada cidade
                                e função; sem as duas, nada é enviado
"""
import base64, contextlib, datetime as dt, gzip, hashlib, hmac, json, math, os, re, subprocess, sys, tempfile, time, unicodedata
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

import requests
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

BASE = "https://quebec.inlog.com.br"
LOGIN = BASE + "/Rastreamento/Apresentacao/Autenticador/Account/Login?ReturnUrl=%2FRastreamento%2FApresentacao%2FAutenticador%2F"
GRID = BASE + "/Rastreamento/Apresentacao/Setores/Setores/CarregarGridPorData?data={d}"
ROTA = BASE + "/Rastreamento/Apresentacao/Setores/Setores/CarregarRotaCompleta?codigoSetor={c}&dt={d}"
PLANO = BASE + "/Rastreamento/Apresentacao/Setores/Setores/CarregarRotasPlanejadas?codigoSetor={c}&data={d}"
PASSAGENS = BASE + "/Rastreamento/Apresentacao/RastreamentoGeral/VeiculosGenerico/BuscarPassagens?latitude={la}&longitude={lo}&raio={r}&dataInicio={d}%2000:00:00&dataFim={d2}%2004:00:00"
DETALHE = BASE + "/Rastreamento/Apresentacao/Setores/Setores/CarregarDetalhesPlanejamentoSetor?codigoSetor={c}&dt={d}&deslocamento=false"
HISTV = BASE + "/Rastreamento/Apresentacao/Setores/Setores/CarregarHistoricoVeiculoPorData?codigoVeiculo={v}&dataHoraInicio={a}&dataHoraFim={b}"
ATIV = BASE + "/Rastreamento/Apresentacao/Setores/Setores/CarregarAtividadesSetor?codigo={c}"   # apontamentos do setor realizado (traz o PESO de cada descarga)
ALARMES = BASE + "/Rastreamento/Apresentacao/RastreamentoGeral/VeiculosGenerico/ConsultarAlarmesSinotico"   # consulta (a INLOG busca por POST; nada é alterado)
CONTEXTO = BASE + "/Rastreamento/Apresentacao/RastreamentoGeral/VeiculoGenericoDetalhes/CarregarContextoAlarme?codigoAlarme={c}"   # local do alarme (consulta)
DIAS = {0: ("SEG",), 1: ("TER",), 2: ("QUA",), 3: ("QUI",), 4: ("SEX",), 5: ("SAB", "SÁB"), 6: ("DOM",)}
FILTRO = "TRINDADE"
PARADA_MIN = 300   # segundos: paradas menores são as paradas normais de coleta
TZ = ZoneInfo("America/Sao_Paulo")
AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, "..", "docs", "dados.enc.json")
HIST = os.path.join(AQUI, "..", "docs", "hist")
RAW_HIST = "https://raw.githubusercontent.com/{repo}/dados/hist/index.json"
DIAS_HIST = 400         # quantos dias ficam guardados para consulta (~13 meses)
DIAS_BUSCA = 120        # até quantos dias para trás o histórico é buscado na INLOG
NOVOS_POR_VEZ = 4       # dias antigos montados por execução (para não atrasar a coleta)
RAIO_GARAGEM = 300      # metros
RAIO_ATERRO = 400       # metros em volta do ponto do aterro
ACESSO_ATERRO = [  # via de acesso ao aterro (OpenStreetMap): Av. dos Angicos + estrada a oeste das lagoas
    [[-16.64807, -49.51898], [-16.64806, -49.5196], [-16.6481, -49.52015], [-16.64819, -49.52062], [-16.64831, -49.52108], [-16.64846, -49.5217], [-16.64853, -49.52224], [-16.64857, -49.52283], [-16.64853, -49.52313], [-16.64844, -49.52357], [-16.64819, -49.52475], [-16.64815, -49.5259], [-16.64828, -49.52651], [-16.64849, -49.52698], [-16.64903, -49.52741], [-16.64925, -49.5277], [-16.64938, -49.52804], [-16.64986, -49.52977], [-16.64992, -49.53021], [-16.6499, -49.53112], [-16.64991, -49.5322], [-16.64985, -49.53282], [-16.6497, -49.53351], [-16.64968, -49.5336], [-16.64966, -49.53373], [-16.64956, -49.53432], [-16.64945, -49.53466], [-16.6484, -49.53653], [-16.64803, -49.53742], [-16.64788, -49.53799], [-16.64693, -49.5398], [-16.64675, -49.54011], [-16.64649, -49.5404], [-16.64607, -49.54087], [-16.64514, -49.54194]],
    [[-16.64968, -49.5336], [-16.64978, -49.5337], [-16.64987, -49.53378], [-16.64996, -49.53383], [-16.65003, -49.53385], [-16.65012, -49.53385], [-16.65022, -49.53384], [-16.65043, -49.53381], [-16.6506, -49.53378], [-16.65074, -49.53377], [-16.65083, -49.53378], [-16.65096, -49.5338], [-16.65123, -49.53386], [-16.65212, -49.53406], [-16.65294, -49.53422], [-16.65436, -49.53452], [-16.65472, -49.53459], [-16.65504, -49.53466], [-16.65519, -49.53469], [-16.65546, -49.53474], [-16.65577, -49.53482], [-16.65601, -49.53487], [-16.65742, -49.53517], [-16.65815, -49.53536], [-16.65833, -49.53544], [-16.65866, -49.53564], [-16.65873, -49.53566], [-16.65889, -49.53569]],
]
RAIO_ACESSO = 30        # metros entre o GPS e a via de acesso
JANELA_ACESSO = 2400    # segundos antes da entrada / depois da saída do aterro
SAIDA_ATERRO = 900      # segundos fora do raio para considerar que o caminhão saiu do aterro
VERSAO_HIST = 17        # sobe quando o histórico ganha campos novos (dias antigos são refeitos)
# 17: macros ajustadas de novo na INLOG (Torre de Controle, 15/12/2026): o histórico inteiro de todas as cidades é refeito.
# A coleta refaz só os últimos 7 dias (REFAZ_DIAS); os mais antigos ficam com o processo de fundo (--refazer, main_refazer).
# 16: "não programado" revisto (turno de qualquer linha do setor na grade e dias da semana do nome): últimos 7 dias refeitos
# 15: macros dos setores corrigidas na INLOG em 10/12/2026 (Torre de Controle): os últimos 30 dias de todas as cidades são
# refeitos com a rota atual e o percentual relido da INLOG
REFAZ_DIAS = {v: 7 for v in range(1, 18)}   # 14: trechos de passagem da rota no mapa; GPS da madrugada não entra como apoio   # versão antiga -> só os últimos N dias são refeitos (13: percentual só nos trechos de coleta; GPS de outro turno não entra no setor)
# Setor que a operação roda em outro turno que o do cadastro da INLOG. Araguari 4001 (SEG/TER): está como DIURNO na INLOG,
# mas sai a partir das 16h25 junto com as rotas da noite (definido pela Torre de Controle em 18/11/2026).
TURNO_FIXO = {"araguari": {"4001": "NOTURNO"}}
# Turno da INLOG que a operação da cidade conta como outro. Anápolis: os setores marcados INTEGRAL na INLOG rodam à noite
# (saem por volta das 19h e vão até a madrugada, como os noturnos): entram no turno noturno (Torre de Controle, 03/12/2026).
TURNO_CIDADE = {"anapolis": {"INTEGRAL": "NOTURNO"}}
REV_CIDADE = {"araguari": 1, "ariquemes": 1, "pirenopolis": 1, "timoteo": 2}   # sobe quando muda algo só de uma cidade: os últimos 7 dias dela são refeitos
# (pirenopolis e timoteo: dias marcados vazios em 01/12 pela coleta que ainda usava o usuário antigo da INLOG)
# (ariquemes: horas passadas para o horário de Brasília em 28/12; os dias mais antigos ficam com o processo de fundo)


def turno_cidade(t):
    """Turno como a operação da cidade conta (TURNO_CIDADE)."""
    return TURNO_CIDADE.get((CID or {}).get("slug"), {}).get(t, t) if t else t


def versao():
    """Versão do histórico da cidade: a geral mais a revisão própria dela."""
    return VERSAO_HIST + REV_CIDADE.get(CID.get("slug"), 0) / 100


ORCAMENTO = 200        # segundos por execução (o laço roda a cada 5 min); o histórico antigo só usa o que sobrar
RECRIPTO_MIN = 20       # dias do histórico regravados com a chave atual em cada execução, mesmo sem sobra
MINIMO_TETO = 60        # segundos: com pedidos presos, o mínimo de dias da regravação e o da conferência param aqui
RECRIPTO_FOLGA = 60     # segundos que a regravação deixa para fechar os dias anteriores (ontem fecha também durante a troca)
CONFERE_CHAVE_MIN, CONFERE_CHAVE_SEG, CONFERE_CHAVE_TETO = 20, 40, 270   # conferência dos já regravados: mínimo de dias, segundos e limite da execução
ESTRAGADO = 5           # execuções em que nenhuma chave abriu o arquivo do dia: depois disso ele sai da conta da troca
PESO_DIAS = 7          # a INLOG lança a pesagem da balança depois que a rota termina: o peso destes últimos dias é conferido a cada execução
PESO_ANTIGOS = 3       # dias mais antigos (até PESO_LIMITE dias) que ganham o peso por execução, no tempo que sobrar
PESO_LIMITE = 60
RAIO_ACESSO_GERAL = 2500   # sem via de acesso desenhada: considera o GPS até 2,5 km do aterro como acesso
CIDADES = json.load(open(os.path.join(AQUI, "cidades.json"), encoding="utf-8"))
CACHE = os.path.join(AQUI, "cache")
_RESP, _T0, CID = {}, time.time(), {}


def gravar_json(obj, arq, **kw):
    """Grava o JSON inteiro de uma vez (arquivo temporário fora da pasta publicada + troca): a coleta e o processo de
    fundo que refaz o histórico leem e gravam os mesmos arquivos, e nenhum dos dois pode ler (nem publicar) pela metade."""
    os.makedirs(CACHE, exist_ok=True)
    os.makedirs(os.path.dirname(arq) or ".", exist_ok=True)
    tmp = os.path.join(CACHE, ".tmp-%d-%s" % (os.getpid(), os.path.basename(arq)))
    with open(tmp, "w") as f:
        json.dump(obj, f, **kw)
    os.replace(tmp, arq)
ITERACOES = 600000      # PBKDF2 da senha do site: quanto maior, mais caro para quem tenta adivinhar a senha (o site lê o número de cada arquivo)
_SAL, _CHAVES = os.urandom(16), {}   # um sal por execução: o celular deriva a chave uma vez para todos os arquivos desta rodada
ITER_CIDADE = 100000    # PBKDF2 da senha de cada cidade (aleatória, derivada da senha do site): basta o mínimo que o site aceita
CRIPTO_V, CRIPTO_HIST = 2, 3   # marca "k" no índice: dia gravado com a chave do painel da cidade (2) ou com a do histórico dela (3)

# Os logs do GitHub Actions de repositório público ficam abertos para qualquer pessoa: por padrão o coletor só
# escreve erros e o resumo. Detalhes de setores e caminhões só com a variável LOG_DETALHADO=1 (use por pouco tempo).
LOG_DETALHADO = os.environ.get("LOG_DETALHADO", "").strip() == "1"
_print = print


def print(*a, **k):
    txt = " ".join(str(x) for x in a)
    if LOG_DETALHADO or txt.startswith(("ERRO", "tempo total", "senha nova")) or "falh" in txt:
        _print(*a, **k)


def norm(txt):
    return unicodedata.normalize("NFKD", txt or "").encode("ascii", "ignore").decode().upper().strip()


EXCLUI = ("DESCARTE", "SERVICO", "INEXISTENTE", "ESPECIA")
EXCLUI_SETOR = EXCLUI + ("DESLOCAMENTO",)   # pelo nome do setor: descarte, serviços e deslocamento não são rota de coleta


FORA_AGENDA = "FORA AGENDA"


def da_cidade(macro, setor=None):
    """Linha da grade da cidade atual. Com o nome do setor, também tira os setores de descarte, serviços e deslocamento que
    a INLOG cadastra dentro do macrossetor domiciliar ("DESCARTE MACRO" em Timóteo, "DESLOCAMENTO" em Anápolis, Luziânia
    e Valparaíso): antes eles apareciam no painel como rotas aguardando ou incompletas com 0%."""
    m = norm(macro)
    return m.split(" - ")[0].strip() == CID["chave"] and not any(k in m for k in EXCLUI) \
        and not (setor is not None and any(k in norm(setor) for k in EXCLUI_SETOR))


def codigo(setor):
    m = re.match(r"\s*(\d{3,})", setor or "")
    return m.group(1) if m else (setor or "").split(" - ")[0].strip()


def usar_cidade(slug):
    """Aponta os caminhos e parâmetros globais para a cidade."""
    global CID, FILTRO, SAIDA, HIST, RAW_HIST, RAW_DADOS, C
    CID = dict(CIDADES[slug], slug=slug)
    C = math.cos(math.radians((CID.get("garagem") or [16.68])[0]))   # metros por grau de longitude na latitude da cidade (Jandira e Ariquemes ficam longe de Trindade)
    FILTRO = CID["chave"]
    raiz = CID.get("raiz", "c/%s/" % slug)
    SAIDA = os.path.join(AQUI, "..", "docs", raiz, "dados.enc.json")
    HIST = os.path.join(AQUI, "..", "docs", raiz, "hist")
    RAW_HIST = "https://raw.githubusercontent.com/{repo}/dados/" + raiz + "hist/index.json"
    RAW_DADOS = "https://raw.githubusercontent.com/{repo}/dados/" + raiz + "dados.enc.json"


FUSO_CIDADE = {"ariquemes": ZoneInfo("America/Porto_Velho")}   # a INLOG dá as horas dela no relógio de lá, como se fossem as de Brasília
# Em cada resposta, onde está a hora no relógio da cidade ("": no próprio item). DataHoraFinalizacao e DataHoraInsercao são do
# servidor da INLOG, já em Brasília. A grade é uma só para todas as cidades: ver grade_em_brasilia.
HORAS_CIDADE = {"CarregarRotaCompleta": {"": ("DataHoraInicio", "DataHoraFim"), "RastreamentoHistorico": ("DataHoraCompleta",),
                                         "SetoresColeta": ("DataHoraInicio", "DataHoraFim"), "PontosParada": ("DataHoraInicio", "DataHoraFim")},
                "BuscarPassagens": {"Historico": ("DataHora",)}, "CarregarHistoricoVeiculoPorData": {"": ("DataHora",)},
                "CarregarAtividadesSetor": {"": ("DataHora",)}}


def fuso_cidade():
    return FUSO_CIDADE.get((CID or {}).get("slug"))


def em_brasilia(t):
    """Hora (sem fuso) do relógio da cidade atual no horário de Brasília."""
    return t.replace(tzinfo=fuso_cidade()).astimezone(TZ).replace(tzinfo=None)


def horas_em_brasilia(url, j):
    """Passa para o horário de Brasília as horas de uma resposta que acabou de chegar da INLOG (uma vez só: quem lê do _RESP já
    recebe corrigida). O painel inteiro trabalha em Brasília; sem isso, a rota de Ariquemes parecia parada há uma hora."""
    onde = HORAS_CIDADE.get(url.split("?")[0].rsplit("/", 1)[-1]) if fuso_cidade() else None
    for c in j if onde and isinstance(j, list) else []:
        for lista, campos in onde.items():
            itens = (c.get(lista) if lista else [c]) if isinstance(c, dict) else None
            for x in itens if isinstance(itens, list) else []:
                for k in campos if isinstance(x, dict) else ():
                    try:
                        t = dt.datetime.fromisoformat(x[k][:19])
                        if t.year > 2000:   # 0001-01-01: sem hora
                            x[k] = em_brasilia(t).isoformat() + x[k][19:]
                    except (KeyError, TypeError, ValueError):   # sem a hora: fica como veio
                        pass
    return j


def grade_em_brasilia(x):
    """Linha da grade com o início e o último sinal ("28/12 14:45") no horário de Brasília. A grade que a INLOG mandou não muda."""
    if not fuso_cidade():
        return x
    x = dict(x)
    for k in ("DisplayDataInicioAtividade", "DisplayUltimoPeriodico"):
        try:
            x[k] = em_brasilia(dt.datetime.strptime("%d/%s" % (dt.datetime.now(TZ).year, x[k].strip()), "%Y/%d/%m %H:%M")).strftime("%d/%m %H:%M")
        except (KeyError, AttributeError, ValueError):
            pass
    return x


EM_BRASILIA = 17.005   # dia do histórico em versão maior que esta já tem as horas em Brasília


def desvio_fuso():
    """Minutos que faltam ao relógio da cidade para o de Brasília (0 nas cidades do mesmo horário)."""
    return int((em_brasilia(EPOCA) - EPOCA).total_seconds() // 60) if fuso_cidade() else 0


def na_hora_da_cidade(v):
    """Dia guardado antes da correção, ainda no relógio da cidade (v: versão dele)."""
    return bool(fuso_cidade()) and float(v or 0) < EM_BRASILIA


def desistir(v):
    """O dia guardado não pôde ser refeito agora e fica como está. Leva a versão atual, para não ser tentado sempre; o que está no
    relógio da cidade fica na versão dele, e volta para a fila depois de 6 horas (pode_refazer)."""
    if na_hora_da_cidade(v.get("v")):
        v["tf"] = int(time.time())
    else:
        v["v"] = versao()
    if (v.get("cf") or 0) < CF_V:   # dia da regra antiga: a INLOG pode só estar fora do ar; mais duas rodadas, uma a cada 6 horas
        v["tf"], v["tr"] = int(time.time()), v.get("tr", 0) + 1
        if v["tr"] >= 3:   # a INLOG já não tem o que é preciso para refazer: o dia fica como foi fechado (cx) e sai da fila
            v["cf"], v["cx"] = CF_V, 1


def marca_fuso():
    """Entra no nome do que fica em CACHE com hora: o que foi guardado antes da correção, na hora da cidade, não é lido como se
    fosse de Brasília."""
    return "-brasilia" if fuso_cidade() else ""


PARALELO = [8]   # consultas simultâneas à INLOG (o processo de fundo usa menos, para não disputar com a coleta)


_CONS = {"n": 0, "ap": 0, "f": 0}   # consultas à INLOG feitas nesta execução (quantas de apontamentos e quantas sem resposta)


def buscar_varios(s, urls, n=None, timeout=90):
    """Baixa várias respostas da INLOG em paralelo e guarda para pegar_json."""
    n = min(n or PARALELO[0], PARALELO[0])
    urls = [u for u in dict.fromkeys(urls) if u not in _RESP]
    if urls and FUNDO[0]:
        esperar_coleta(time.time() + 900)
    def um(u):
        if FUNDO[0]:   # a coleta ao vivo começou no meio do lote: o fundo para até ela terminar
            esperar_coleta(time.time() + 900)
        _CONS["n"] += 1
        try:
            r = s.get(u, timeout=timeout, headers={"X-Requested-With": "XMLHttpRequest", "Accept": "application/json"})
            j = horas_em_brasilia(u, r.json())
            _CONS["f"] += r.status_code >= 400   # erro com texto válido: fica guardado, e pegar_json não pede de novo
            return u, j
        except Exception:
            return u, None
    with ThreadPoolExecutor(n) as ex:
        for u, j in ex.map(um, urls):
            if j is not None:
                _RESP[u] = j


def arq_grades(nome):
    """O que frota_recente guarda das grades (frota ou setores). O processo de fundo está em outra época e tem o arquivo dele: com um
    só, cada dia antigo refeito fazia a coleta baixar de novo as duas semanas."""
    return os.path.join(CACHE, nome + ("_grade_fundo.json" if FUNDO[0] else "_grade.json"))


def frota_recente(s, dia, dias=14):
    """Caminhões que apareceram em algum setor da cidade na grade da INLOG nas últimas 2 semanas. O caminhão reserva ou
    de apoio (ex.: AR-003) nem sempre está na grade de hoje ou de ontem (segunda-feira, depois do domingo), e sem isso o
    GPS dele era ignorado. A grade de um dia que já passou não muda: cada dia é baixado uma vez por execução do workflow."""
    arq = arq_grades("frota")
    try:
        memo = json.load(open(arq))
    except Exception:
        memo = {}
    cat = setores_guardados()
    d0 = dt.date.fromisoformat(dia)
    dias_ = [(d0 - dt.timedelta(days=k)).isoformat() for k in range(2, dias + 1)]
    faltam = [d for d in dias_ if d not in memo or d not in cat]
    if faltam:
        buscar_varios(s, [GRID.format(d=d) for d in faltam], n=4)
    for d in faltam:
        try:
            g = pegar_json(s, GRID.format(d=d))
        except (SystemExit, Exception):
            continue
        pares = set()
        if not ((g or {}).get("Data") or {}).get("Data"):   # veio vazia agora: não fica guardada
            continue
        for y in (g or {}).get("Data", {}).get("Data") or []:
            m = norm(y.get("MacroSetor"))
            if any(k in m for k in EXCLUI):
                continue
            for k in ("Veiculo", "Placa"):
                if y.get(k):
                    pares.add((m.split(" - ")[0].strip(), re.sub(r"[^0-9A-Z]", "", norm(y[k]))))
        memo[d] = sorted(pares)
        cat[d] = sorted({(y.get("MacroSetor") or "", y["Setor"], y["CodigoSetor"]) for y in (g or {}).get("Data", {}).get("Data") or [] if y.get("Setor") and y.get("CodigoSetor")})
        _RESP.pop(GRID.format(d=d), None)   # a grade antiga não precisa ficar na memória
    perto = lambda d: abs((dt.date.fromisoformat(d) - d0).days) <= 40   # o processo de fundo vai de dia em dia, cidade por cidade: fica com os vizinhos
    memo, cat = ({d: v for d, v in m.items() if d in dias_ or FUNDO[0] and perto(d)} for m in (memo, cat))
    CATALOGO.clear(); CATALOGO[dia] = cat   # o arquivo pode estar em outro dia
    try:
        gravar_json(memo, arq)
        if faltam:
            gravar_json(cat, arq_grades("setores"))
    except OSError:
        pass
    return {v for d in dias_ for c, v in memo.get(d, []) if c == CID["chave"]}


CATALOGO = {}


def setores_guardados():
    """Setores de cada dia das grades que frota_recente já baixou: {dia: [[macrossetor, setor, código]]}."""
    try:
        return json.load(open(arq_grades("setores")))
    except Exception:
        return {}


def setores_recentes(s, dia, dias=14):
    """Setores da cidade que estiveram na grade nas últimas 2 semanas: {código do setor: linha com o nome e o código na INLOG}, o
    registro mais novo de cada um. Vem do que frota_recente guardou, sem consultar a INLOG de novo."""
    ini, out = (dt.date.fromisoformat(dia) - dt.timedelta(days=dias)).isoformat(), {}
    for d, L in sorted((CATALOGO.get(dia) or setores_guardados()).items()):
        for macro, setor, cod in L if ini <= d < dia else ():
            if da_cidade(macro, setor):
                out[codigo(setor)] = {"Setor": setor, "CodigoSetor": cod}
    return out


def limpar_respostas():
    for u in [u for u in _RESP if "CarregarGridPorData" not in u]:
        _RESP.pop(u)


def aneis_cidade(s, linhas, dia):
    """Polígonos dos setores: Trindade vem do arquivo; as outras cidades da INLOG (guardados em cache)."""
    if CID.get("cad"):
        return {}
    arq = os.path.join(CACHE, "aneis_%s.json" % CID["slug"])
    try:
        cache = json.load(open(arq))
    except Exception:
        cache = {}
    falta = {str(x["CodigoSetor"]) for x in linhas if x.get("CodigoSetor") and str(x["CodigoSetor"]) not in cache}
    if falta:
        buscar_varios(s, [DETALHE.format(c=c, d=dia) for c in falta])
        for c in falta:
            j = _RESP.get(DETALHE.format(c=c, d=dia))
            if not isinstance(j, dict) or "Setor" not in j:
                continue   # a INLOG não respondeu agora: tenta de novo na próxima coleta (antes o setor ficava horas sem polígono)
            areas = (j.get("Setor") or {}).get("Areas") or []
            cache[c] = [[[round(q["Latitude"] / 1e6, 5), round(q["Longitude"] / 1e6, 5)] for q in a.get("Coordenadas") or []] for a in areas]
        gravar_json(cache, arq)
    return cache


def falha(msg):
    print("ERRO:", msg)
    sys.exit(1)


# ---------------------------------------------------------------- INLOG
LOGIN_RECUSADO = os.path.join(CACHE, "login_recusado.json")   # logins recusados seguidos (para não bloquear o usuário na INLOG)


def mensagem_login(html):
    """O aviso que a INLOG mostra na tela de login (senha inválida, expirada, usuário bloqueado...), sem nenhum dado nosso."""
    m = re.search(r'class="[^"]*(?:validation-summary-errors|field-validation-error|text-danger|alert-danger|alert-warning)[^"]*"[^>]*>(.*?)</(?:div|span|ul|p)>', html, re.S)
    t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", m.group(1))).strip() if m else ""
    return t[:120]


def entrar():
    u, p = os.environ.get("INLOG_USUARIO"), os.environ.get("INLOG_SENHA")
    if not u or not p:
        falha("cadastre os secrets INLOG_USUARIO e INLOG_SENHA")
    try:
        rec = json.load(open(LOGIN_RECUSADO))
    except Exception:
        rec = {"n": 0, "t": 0}
    if rec.get("n"):   # login recusado nas últimas tentativas: espaça as novas (5, 10, 20 e depois 30 min)
        espera = min(30, 5 * 2 ** (rec["n"] - 1)) * 60
        if time.time() - rec["t"] < espera - 30:
            prox = dt.datetime.fromtimestamp(rec["t"] + espera, TZ).strftime("%H:%M")
            falha("login recusado pela INLOG %d vez(es) seguidas; nova tentativa às %s (confira usuário e senha)" % (rec["n"], prox))
    s = requests.Session()
    s.headers["User-Agent"] = "Mozilla/5.0 (coletor-trindade)"
    r = s.get(LOGIN, timeout=60)
    m = re.search(r'name="__RequestVerificationToken"[^>]*value="([^"]+)"', r.text)
    if not m:
        falha("não achei o formulário de login da INLOG (status %s)" % r.status_code)
    dados = {"__RequestVerificationToken": m.group(1), "UserName": u, "Password": p,
             "UsuarioAutenticador": "", "UrlAutenticador": "", "EsqueceuSenha": "False", "entrar": "Entrar"}
    r = s.post(LOGIN, data=dados, timeout=60, allow_redirects=True)
    if "name=\"Password\"" in r.text and "Account/Login" in r.url:
        aviso = mensagem_login(r.text)
        gravar_json({"n": rec.get("n", 0) + 1, "t": time.time()}, LOGIN_RECUSADO)
        falha("login recusado pela INLOG (confira usuário e senha)" + (" · aviso da INLOG: " + aviso if aviso else ""))
    if rec.get("n"):
        try:
            os.remove(LOGIN_RECUSADO)
        except OSError:
            pass
    return s


FUNDO = [False]   # True no processo de fundo: cede a INLOG para a coleta enquanto ela roda


def pegar_json(s, url):
    if url in _RESP:
        return _RESP[url]
    if FUNDO[0]:
        esperar_coleta(time.time() + 900)
    _CONS["n"] += 1
    _CONS["f"] += 1   # vale como falha até a resposta abrir
    r = s.get(url, timeout=90, headers={"X-Requested-With": "XMLHttpRequest", "Accept": "application/json"})
    try:
        j = horas_em_brasilia(url, r.json())
        if "CarregarGridPorData" in url:   # a grade do dia traz todas as cidades: baixa uma vez só
            _RESP[url] = j
        _CONS["f"] -= r.status_code < 400
        return j
    except ValueError:
        falha("resposta inesperada da INLOG em %s (status %s): %s" % (url.split("?")[0], r.status_code, r.text[:150].replace("\n", " ")))


def pegar_lista(s, url):
    """Rota e passagens: a INLOG devolve uma lista (ou nada). Outra coisa no lugar é erro, mesmo com o código 200."""
    j = pegar_json(s, url) or []
    if not isinstance(j, list):
        _CONS["f"] += 1
        raise RuntimeError("resposta inesperada da INLOG")
    return [{**c, "RastreamentoHistorico": sem_pontos_longe(c["RastreamentoHistorico"])} if isinstance(c, dict) and c.get("RastreamentoHistorico") else c for c in j]


# ---------------------------------------------------------------- geometria
C = math.cos(math.radians(16.68))


def dist_m(a, b):
    return math.hypot((a[0] - b[0]) * 110574, (a[1] - b[1]) * 111320 * C)


LONGE_KM = 150       # ponto do GPS mais longe que isso da garagem da cidade: posição errada do rastreador
SALTO_KMH, SALTO_M = 150, 5000   # deslocamento impossível entre dois pontos: mais longe e mais rápido que isso
VEL_MEDIA_MAX = 80   # km/h: média acima disso é defeito nos dados, e a rota fica sem o número (o mesmo limite está em docs/telas.js)


def sem_pontos_longe(H):
    """Rastreio de um controle sem os pontos do outro lado do mundo: o rastreador às vezes manda alguns, e a INLOG soma a ida e
    a volta na distância."""
    g = CID.get("garagem") or (CID.get("slug") and (ruas_da_cidade(CID["slug"]) or [None] * 4)[3])
    if not g:
        return H

    def longe(h):
        p = h.get("Posicao") or {}
        la, lo = p.get("Latitude"), p.get("Longitude")
        return la is not None and lo is not None and dist_m((la, lo), g) > LONGE_KM * 1000
    return [h for h in H if not longe(h)]


def andou(trilhas, km_pt):
    """Quilômetros e horas de rastreio, somados caminhão por caminhão. trilhas: veículo -> [(hora, (lat, lon))]; km_pt:
    (veículo, hora) -> km que a INLOG mediu desde o ponto anterior. Se ela mediu a partir de um ponto que saiu
    (sem_pontos_longe), vale a linha reta. Deslocamento impossível, de posição errada perto da cidade, não soma."""
    km = h = 0
    for v, tr in trilhas.items():
        u = sorted(dict(tr).items())
        for (t_, a), (t, b) in zip(u, u[1:]):
            reta, inlog = dist_m(a, b) / 1000, km_pt.get((v, t)) or 0
            if reta * 1000 > SALTO_M and reta > (t - t_).total_seconds() / 3600 * SALTO_KMH:
                continue
            km += inlog if inlog <= 2 * reta + .3 else reta
        if u:
            h += (u[-1][0] - u[0][0]).total_seconds() / 3600
    return km, h


def coleta_no_setor(trilhas, no_setor):
    """Quilômetros e horas coletando dentro do setor, somados caminhão por caminhão. trilhas: veículo -> [(hora, (lat, lon), ...)];
    no_setor(ponto) diz se o ponto é do setor. Só soma o trecho com as duas pontas no setor e até VEL_COLETA: o caminho até o
    setor, a ida ao aterro, a passagem rápida e o buraco de sinal (mais de 10 min) ficam fora dos quilômetros e das horas."""
    km = h = 0
    for tr in trilhas.values():
        u = sorted({p[0]: p[1] for p in tr}.items())
        dentro_ = [no_setor(q) for _, q in u]
        for i in range(1, len(u)):
            seg_ = (u[i][0] - u[i - 1][0]).total_seconds()
            if not (dentro_[i - 1] and dentro_[i]) or seg_ > 600:
                continue
            d = dist_m(u[i - 1][1], u[i][1]) / 1000
            if d <= seg_ / 3600 * VEL_COLETA:
                km += d
                h += seg_ / 3600
    return km, h


def paradas_unicas(P):
    """Paradas longas sem as repetidas, na ordem da hora. P: [(caminhão, início, fim, segundos, lat, lon)], com as horas como a
    INLOG manda. Com dois controles do mesmo caminhão, ela devolve a mesma parada nos dois: vale a medida mais longa. Paradas
    de caminhões diferentes, ou seguidas uma da outra, ficam todas."""
    out = []
    for p in sorted(P, key=lambda p: -p[3]):
        a = dt.datetime.fromisoformat(p[1][:19]) if p[1] else None
        b = a and a + dt.timedelta(seconds=p[3])
        if a and any(v == p[0] and i and (min(b, f) - max(a, i)).total_seconds() > p[3] / 2 for v, i, f, _ in out):
            continue   # mais da metade dela está dentro de outra do mesmo caminhão
        out.append((p[0], a, b, p))
    return [p for *_, p in sorted(out, key=lambda x: x[3][1] or "")]


def vel_media(km, h):
    """Velocidade média (km/h) de um caminhão da rota: km e horas são a soma de todos eles."""
    v = round(km / h, 1) if h > 0 else None
    return v if v is not None and v <= VEL_MEDIA_MAX else None


def dec(txt):
    v = [int(x, 36) for x in txt.split(",")] if txt else []
    out, la, lo = [], 0, 0
    for i in range(0, len(v), 2):
        la += v[i]; lo += v[i + 1]; out.append((la / 1e5, lo / 1e5))
    return out


def b36(n):
    d, neg, n, r = "0123456789abcdefghijklmnopqrstuvwxyz", n < 0, abs(n), ""
    while True:
        r = d[n % 36] + r; n //= 36
        if not n:
            return ("-" if neg else "") + r


def enc(pts):
    """Inverso de dec(): deltas em base 36 com 5 casas decimais."""
    out, la, lo = [], 0, 0
    for a, b in pts:
        A, B = round(a * 1e5), round(b * 1e5)
        out += [b36(A - la), b36(B - lo)]; la, lo = A, B
    return ",".join(out)


def simplificar(pts, tol=6):
    """Douglas-Peucker em metros: tira pontos redundantes do rastreio sem mudar o desenho."""
    return [pts[i] for i in simplificar_idx(pts, tol)]


def rastro_com_hora(u, dia, folga=120):
    """Rastreio simplificado [veículo, início, fim, pontos, horas]: horas = segundos desde a meia-noite do dia em cada ponto
    (deltas em base 36). Guarda um ponto a cada 2 min, no máximo, para o painel mostrar a hora em que o caminhão passou em cada rua."""
    T = [t for t, _ in u]
    idx = simplificar_idx([q for _, q in u])
    cheio = [idx[0]]
    for j in idx[1:]:
        i = cheio[-1]
        for m in range(i + 1, j):
            if (T[m] - T[cheio[-1]]).total_seconds() >= folga and (T[j] - T[m]).total_seconds() >= folga / 2:
                cheio.append(m)
        cheio.append(j)
    zero = dt.datetime.fromisoformat(dia)
    seg = [int((T[i] - zero).total_seconds()) for i in cheio]
    return enc([u[i][1] for i in cheio]), ",".join(b36(b - a) for a, b in zip([0] + seg, seg))


def simplificar_idx(pts, tol=6):
    """Índices dos pontos que ficam no Douglas-Peucker."""
    if len(pts) < 3:
        return list(range(len(pts)))
    manter, pilha = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while pilha:
        i, j = pilha.pop()
        a, b = pts[i], pts[j]
        ab = dist_m(a, b)
        best, k = -1, None
        for m in range(i + 1, j):
            p = pts[m]
            if ab < 1:
                dd = dist_m(p, a)
            else:
                x1, y1 = (b[1] - a[1]) * 111320 * C, (b[0] - a[0]) * 110574
                x0, y0 = (p[1] - a[1]) * 111320 * C, (p[0] - a[0]) * 110574
                dd = abs(x1 * y0 - y1 * x0) / ab
            if dd > best:
                best, k = dd, m
        if best > tol:
            manter.add(k); pilha += [(i, k), (k, j)]
    return sorted(manter)


VEL_COLETA = 40   # km/h: para reconhecer apoio e setor sem controle e para a velocidade de coleta (acima disso o caminhão está só passando)
RAIO_GPS = 35     # metros entre o GPS e a rua da rota (erro do GPS + largura de avenidas com canteiro)


def cobertura(lin, trv, raio=RAIO_GPS, vel_max=None, amostra=None):
    """Percentual dos trechos de coleta da rota programada (lin) por onde o GPS do caminhão passou, a até `raio` metros.
    trv = {veículo: [(hora, (lat, lon), velocidade)]}. Com vel_max, trecho rodado acima dessa velocidade não conta
    (usado só para reconhecer apoio: caminhão que atravessa o setor depressa não está coletando nele)."""
    xy = lambda p: (p[1] * 111320 * C, p[0] * 110574)
    segs, grade = [], {}
    for pts in trv.values():
        u = sorted({t: (p, vel) for t, p, vel in pts}.items())
        for (t1, (a, va)), (t2, (b, vb)) in zip(u, u[1:]):
            A, B = xy(a), xy(b)
            s_ = (t2 - t1).total_seconds()
            vm = math.hypot(B[0] - A[0], B[1] - A[1]) / s_ * 3.6 if s_ else 0
            if s_ > 180 or (vel_max is not None and min(va, vb) > vel_max and vm > vel_max):
                continue   # buraco no GPS (ou, com vel_max, trecho rodado rápido: só passando)
            k = len(segs); segs.append((A, B))
            n = max(1, int(math.hypot(B[0] - A[0], B[1] - A[1]) // 25))
            for j in range(n + 1):
                q = (A[0] + (B[0] - A[0]) * j / n, A[1] + (B[1] - A[1]) * j / n)
                grade.setdefault((int(q[0] // 50), int(q[1] // 50)), set()).add(k)

    def perto(p):
        cx, cy = int(p[0] // 50), int(p[1] // 50)
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for k in grade.get((cx + di, cy + dj), ()):
                    (ax, ay), (bx, by) = segs[k]
                    dx, dy = bx - ax, by - ay
                    L = dx * dx + dy * dy
                    t = max(0, min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L)) if L else 0
                    if math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy) <= raio:
                        return True
        return False
    tot = ok = 0
    for _, pts in lin:
        P = [xy(q) for q in pts]
        for a, b in zip(P, P[1:]):
            L = math.hypot(b[0] - a[0], b[1] - a[1]); n = max(1, int(math.ceil(L / 10)))
            for j in range(n):
                q = (a[0] + (b[0] - a[0]) * (j + .5) / n, a[1] + (b[1] - a[1]) * (j + .5) / n)
                tot += L / n
                feito = perto(q)
                if feito:
                    ok += L / n
                if amostra is not None:   # (lat, lon, metros, coletado?)
                    amostra.append((q[1] / 110574, q[0] / (111320 * C), L / n, feito))
    return round(100 * ok / tot, 1) if tot else None


def diag_cobertura(lin, trv, vel_max=VEL_COLETA):
    """Diagnóstico (só no log): percentual da rota com cada regra do rastreio.
    A = regra antiga (25 km/h) · B = regra atual (VEL_COLETA, pontas ou média) · C = B + buraco de sinal curto (até 250 m)
    D = sem filtro de velocidade · mapa = como o mapa pinta (só distância) · D40 = D a até 40 m."""
    xy = lambda p: (p[1] * 111320 * C, p[0] * 110574)
    segs, grade = [], {}
    for pts in trv.values():
        u = sorted({t: (p, vel) for t, p, vel in pts}.items())
        for (t1, (a, va)), (t2, (b, vb)) in zip(u, u[1:]):
            A, B = xy(a), xy(b)
            d, s_ = math.hypot(B[0] - A[0], B[1] - A[1]), (t2 - t1).total_seconds()
            if d > 1500:
                continue
            vm = d / s_ * 3.6 if s_ else 0
            lento = min(va, vb) <= vel_max
            cl = (s_ <= 180 and min(va, vb) <= 25, s_ <= 180 and (lento or vm <= vel_max),
                  (s_ <= 180 or d <= 250) and (lento or vm <= vel_max), s_ <= 180, True)
            k = len(segs); segs.append((A, B, cl))
            n = max(1, int(d // 25))
            for j in range(n + 1):
                q = (A[0] + (B[0] - A[0]) * j / n, A[1] + (B[1] - A[1]) * j / n)
                grade.setdefault((int(q[0] // 50), int(q[1] // 50)), set()).add(k)
    tot, ok, faixa = 0, [0] * 6, [0, 0, 0]   # sem coleta: GPS a até 50 m, 50-75 m, mais longe
    for _, pts in lin:
        P = [xy(q) for q in pts]
        for a, b in zip(P, P[1:]):
            L = math.hypot(b[0] - a[0], b[1] - a[1]); n = max(1, int(math.ceil(L / 10)))
            for j in range(n):
                p = (a[0] + (b[0] - a[0]) * (j + .5) / n, a[1] + (b[1] - a[1]) * (j + .5) / n)
                md = [1e9] * 5
                cx, cy = int(p[0] // 50), int(p[1] // 50)
                for di in (-2, -1, 0, 1, 2):
                    for dj in (-2, -1, 0, 1, 2):
                        for k in grade.get((cx + di, cy + dj), ()):
                            (ax, ay), (bx, by), cl = segs[k]
                            dx, dy = bx - ax, by - ay
                            L2 = dx * dx + dy * dy
                            t = max(0, min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L2)) if L2 else 0
                            dd = math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy)
                            for i in range(5):
                                if cl[i] and dd < md[i]:
                                    md[i] = dd
                tot += L / n
                for i in range(5):
                    if md[i] <= (25 if i == 0 else RAIO_GPS):
                        ok[i] += L / n
                if md[3] <= 40:
                    ok[5] += L / n
                if md[1] > RAIO_GPS:
                    faixa[0 if md[4] <= 50 else 1 if md[4] <= 75 else 2] += L / n
    if not tot:
        return "sem rota"
    pc = [round(100 * x / tot, 1) for x in ok]
    return "antes(25 km/h, 25 m)=%s agora(%d km/h, %d m)=%s C=%s sem_limite=%s mapa=%s D40=%s · rota %.1f km · sem coleta com GPS a %d-50 m: %d m, 50-75 m: %d m, mais longe: %d m" % (
        pc[0], vel_max, RAIO_GPS, *pc[1:], tot / 1000, RAIO_GPS, *faixa)


def coletou_no_setor(c, aneis, minimo=20, gar=None):
    """O caminhão do controle andou em velocidade de coleta dentro do setor (polígono ou até 30 m da borda)?
    Controle aberto no setor errado (ex.: motorista escolheu outro setor na INLOG) não tem esses pontos.
    Pontos no raio da garagem não contam (a garagem fica colada no setor 3005)."""
    aneis = [list(r) + [r[0]] for r in aneis or [] if len(r) > 2]
    if not aneis:
        return True
    la = [q[0] for r in aneis for q in r]; lo = [q[1] for r in aneis for q in r]
    cx = (min(la) - .001, max(la) + .001, min(lo) - .001, max(lo) + .001)
    n = 0
    for h in c.get("RastreamentoHistorico") or []:
        if (h.get("Velocidade") or 0) > 25 or not h.get("Posicao"):
            continue
        p = (h["Posicao"]["Latitude"], h["Posicao"]["Longitude"])
        if not (cx[0] <= p[0] <= cx[1] and cx[2] <= p[1] <= cx[3]) or (gar and dist_m(p, gar) <= RAIO_GARAGEM):
            continue
        if any(dentro(p, r) for r in aneis) or any(dist_linha(p, r) <= 30 for r in aneis):
            n += 1
            if n >= minimo:
                return True
    return False


def previsao(lin, trv, pct, janela=45):
    """Corrida contra o relógio: ritmo de cobertura da rota pelo GPS (% por hora, últimos 45 min) e hora prevista para chegar a 95%."""
    pts = [p for tr in trv.values() for p in tr]
    if not pts:
        return {}
    t1, t0 = max(p[0] for p in pts), min(p[0] for p in pts)
    if (dt.datetime.now(TZ).replace(tzinfo=None) - t1).total_seconds() > 1800:
        return {}   # sem GPS recente: o setor não está rodando agora
    corte = t1 - dt.timedelta(minutes=janela)
    if corte <= t0 + dt.timedelta(minutes=10):
        h, ganho = (t1 - t0).total_seconds() / 3600, pct
    else:
        antes = cobertura(lin, {v: [p for p in tr if p[0] <= corte] for v, tr in trv.items()}) or 0
        h, ganho = janela / 60, pct - antes
    if h < 0.25:
        return {}
    ritmo = ganho / h
    out = {"ritmo": round(ritmo, 1)}
    if ritmo >= 1 and (95 - pct) / ritmo <= 12:
        out["eta"] = (t1 + dt.timedelta(hours=(95 - pct) / ritmo)).strftime("%H:%M")
    return out


def saida_aterro(setores, por_veic, A):
    """Último ponto de coleta (devagar, dentro do setor) antes de cada ida ao aterro, para marcar no mapa do setor."""
    por_s = {o["s"]: o for o in setores}
    for a in A:
        ini = dt.datetime.strptime(a["ini"], "%Y-%m-%d %H:%M")
        pts = por_veic.get(a["v"]) or {}
        for cod in a["s"]:
            o = por_s.get(cod)
            if not o:
                continue
            aneis = [r for r in o.get("ring") or [] if len(r) > 2]
            cand = [t for t, (pos, vel, c) in pts.items() if c == cod and t < ini and vel <= 25 and (not aneis or any(dentro(pos, r) for r in aneis))]
            if cand:
                t = max(cand)
                o.setdefault("uat", []).append([round(pts[t][0][0], 5), round(pts[t][0][1], 5), t.strftime("%H:%M"), a["v"], a["ini"][11:]])


CAIXA = 0.0165     # graus (~1,8 km): a INLOG devolve as passagens numa caixa de 0,018 grau para cada lado do ponto pedido;
MAX_CAIXAS = 4     # o "raio" não aumenta essa caixa. Setor sem controle maior que ela é coberto com até MAX_CAIXAS pedidos.


def urls_passagens(o, dia, n=1):
    """Endereços das passagens (GPS de todos os veículos) em volta da rota do setor, do dia operacional (até 04h do dia
    seguinte). n = quantas caixas pedir: 1 = só em volta do centro da rota; mais = as partes com mais rota a coletar."""
    pts = [tuple(q) for _, l in o["lin"] for q in l]
    if not pts:
        return []
    d2 = (dt.date.fromisoformat(dia) + dt.timedelta(days=1)).isoformat()
    fmt = lambda la, lo: PASSAGENS.format(la=round(la, 6), lo=round(lo, 6), r=2000, d=dia, d2=d2)
    c = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    if n <= 1 or all(abs(p[0] - c[0]) <= CAIXA and abs(p[1] - c[1]) <= CAIXA for p in pts):
        return [fmt(*c)]
    lado, cel = 0.03, {}
    for _, l in o["lin"]:
        for a, b in zip(l, l[1:]):
            L = dist_m(a, b); m = max(1, int(L // 100))
            for k in range(m):
                q = (a[0] + (b[0] - a[0]) * (k + .5) / m, a[1] + (b[1] - a[1]) * (k + .5) / m)
                key = (math.floor(q[0] / lado), math.floor(q[1] / lado))
                cel[key] = cel.get(key, 0) + L / m
    return [fmt((i + .5) * lado, (j + .5) * lado) for (i, j), _ in sorted(cel.items(), key=lambda x: -x[1])[:n]]


def passagens(s, o, dia, n=1):
    """Blocos de passagens de todas as caixas do setor (um veículo pode vir em mais de um bloco)."""
    out = []
    for u in urls_passagens(o, dia, n):
        out += pegar_lista(s, u)
    return out


def dia_operacional(dia):
    """O dia de coleta vai das 02h às 04h do dia seguinte (o turno da noite passa da meia-noite)."""
    a = dt.datetime.fromisoformat(dia) + dt.timedelta(hours=2)
    return a, a + dt.timedelta(hours=26)


def MADRUGADA(dia):
    """04h do dia: antes disso, o GPS de um caminhão que não tem controle do setor é o fim do turno da noite anterior
    (ex.: TM-06 coletando até 02h43 de 01/12 no turno da noite de 30/11 aparecia como apoio no 3004 diurno de 01/12)."""
    return dt.datetime.fromisoformat(dia) + dt.timedelta(hours=4)


def periodos_coleta(dl, folga=300):
    """Junta os pontos lentos dentro do setor em períodos seguidos (até 5 min entre um ponto e o próximo). Pontos soltos
    ao longo do dia (caminhão que só atravessa o setor indo para outro lugar) não formam um período de coleta."""
    per = []
    for x in dl:
        if per and (x[0] - per[-1][-1][0]).total_seconds() <= folga:
            per[-1].append(x)
        else:
            per.append([x])
    return per


def nos_periodos(tr, per):
    """Pontos do rastreio que caem dentro dos períodos de coleta."""
    jan = [(p[0][0], p[-1][0]) for p in per]
    return [x for x in tr if any(a <= x[0] <= b for a, b in jan)]


INICIO_TURNO = {"MATUTINO": 7, "MANHA": 7, "DIURNO": 8, "INTEGRAL": 8, "VESPERTINO": 14, "TARDE": 14, "NOTURNO": 20}
CAT_TURNO = {"DIURNO": "D", "DIURNA": "D", "MATUTINO": "D", "MANHA": "D", "VESPERTINO": "T", "VESPERTIDO": "T", "TARDE": "T",
             "NOTURNO": "N", "INTEGRAL": "I"}
GRAFIA_TURNO = {"DIURNA": "DIURNO", "VESPERTIDO": "VESPERTINO"}   # erros de digitação que aparecem nos nomes da INLOG
TURNOS_NOME = [0]   # setores em que o turno veio do nome do setor (campo da grade vazio ou de outro turno)


def turno_no_nome(x):
    """Turno escrito no nome do setor ("3003 - TER/QUI/SAB - DIURNO - DOMICILIAR - ARAGUARI" -> "DIURNO")."""
    return next((p for p in re.findall(r"[A-Z]+", norm(x.get("Setor") or "")) if p in CAT_TURNO), None)


SEMANA = {"SEG": 0, "TER": 1, "QUA": 2, "QUI": 3, "SEX": 4, "SAB": 5, "DOM": 6}


def dias_no_nome(x):
    """Dias da semana escritos no nome do setor ("3003 - TER/QUI/SAB - DIURNO - ..." -> {1, 3, 5}; "SEG A SAB" -> 0 a 5;
    "DIARIO" -> todos). None quando o nome não traz os dias."""
    for parte in re.split(r"\s+-\s+", norm(x.get("Setor") or "")):
        toks = re.findall(r"[A-Z]+", parte)
        if toks and toks[0] in ("DIARIO", "DIARIA", "DIARIAMENTE"):
            return set(range(7))
        dias, prev, faixa = set(), None, False
        for t in toks:
            if t in ("A", "ATE"):
                faixa = True
                continue
            if t in ("E",):
                continue
            d = SEMANA.get(t[:3]) if len(t) == 3 or t.startswith(("SEGUND", "TERC", "QUART", "QUINT", "SEXT", "SABAD", "DOMING")) else None
            if d is None:
                dias = None
                break
            k = d if not (faixa and prev is not None) else prev
            while True:   # "SEG A SEX": todos os dias da faixa
                dias.add(k)
                if k == d:
                    break
                k = (k + 1) % 7
            prev, faixa = d, False
        if dias:
            return dias
    return None


def rotulos_turno(linhas):
    """Como a cidade chama cada turno no campo da grade (Ariquemes chama o diurno de MANHA; Trindade, de MATUTINO)."""
    cont = {}
    for y in linhas:
        p, campo = turno_no_nome(y), norm(y.get("Turno") or "")
        if p and CAT_TURNO.get(campo) == CAT_TURNO[p]:
            c = cont.setdefault(CAT_TURNO[p], {})
            c[campo] = c.get(campo, 0) + 1
    return {k: max(c, key=c.get) for k, c in cont.items()}


def turno_do_setor(x, rotulos=None):
    """Turno programado do setor. O nome do setor na INLOG traz o turno; o campo "Turno" da grade às vezes vem vazio
    (1003 de Araguari em 17/11; setores matutinos de Trindade) ou de outro turno. Vale o campo, a não ser que esteja vazio
    ou seja de outro turno que o do nome (diurno x vespertino x noturno): aí vale o nome, escrito como a cidade escreve
    esse turno no campo. Sinônimos (DIURNO e MANHA) e o "INTEGRAL" ficam como o campo, para não mudar como cada cidade
    separa suas turmas. O horário em que o caminhão trabalhou NÃO muda o turno: setor diurno feito à tarde continua no
    diurno e setor noturno começado cedo continua no noturno."""
    p = turno_no_nome(x)
    campo = norm(x.get("Turno") or "") or None
    if p and (not campo or (CAT_TURNO.get(campo) in ("D", "T", "N") and CAT_TURNO[p] in ("D", "T", "N") and CAT_TURNO.get(campo) != CAT_TURNO[p])):
        TURNOS_NOME[0] += 1
        return (rotulos or {}).get(CAT_TURNO[p]) or GRAFIA_TURNO.get(p, p)
    return campo


SEM_MACRO_COB, SEM_MACRO_PTS = 10, 30   # caminhão sem macro num setor: a partir de 10% da rota e 30 pontos coletando (menos que isso, estava de passagem)
SEM_MACRO_VEL = 12, 15                  # km/h de média no setor: até 12, ou até 15 com 20% ou mais da rota (nas coletas com macro de 30/12/2026, 97% ficaram até 11; travessia fica acima de 15)
CAMPOS_GPS = ("sit", "fonte", "veic", "pgps", "entrada", "ini", "gps", "dist", "vel", "fim_gps", "pos", "ult", "vivo", "ritmo", "eta", "cedo")
GPSX = {}


def ao_vivo(trv):
    """Posição mais recente de cada caminhão e a velocidade média dos últimos 10 min (placa no mapa)."""
    out = []
    for v, pts_v in trv.items():
        u_ = sorted(pts_v, key=lambda p: p[0])
        if not u_:
            continue
        tl = u_[-1][0]
        rec = [p for p in u_ if (tl - p[0]).total_seconds() <= 600]
        h_ = (rec[-1][0] - rec[0][0]).total_seconds() / 3600
        km_ = sum(dist_m(a[1], b[1]) for a, b in zip(rec, rec[1:])) / 1000
        out.append([v, round(u_[-1][1][0], 5), round(u_[-1][1][1], 5), tl.strftime("%H:%M"), round(u_[-1][2] or 0), round(km_ / h_) if h_ >= .05 else None])
    return out


def vel_pontos(tr):
    """Velocidade média (km/h) entre pontos seguidos do rastreador."""
    par = [(p, q) for p, q in zip(tr, tr[1:]) if 0 < (q[0] - p[0]).total_seconds() <= 180]
    h = sum((q[0] - p[0]).total_seconds() for p, q in par) / 3600
    return sum(dist_m(p[1], q[1]) for p, q in par) / 1000 / h if h else 999


def coleta_sem_macro(lin, tr, per):
    """O caminhão coletou no setor, ou só atravessou? Cada período é medido sozinho, para uma travessia à tarde não apagar a coleta
    da manhã. Devolve (% da rota, pontos dos períodos que valem, pontos lentos deles no setor) ou None."""
    for vmax, cmin in ((SEM_MACRO_VEL[1], 20), (SEM_MACRO_VEL[0], SEM_MACRO_COB)):
        vale = [p for p in per if vel_pontos(nos_periodos(tr, [p])) <= vmax]
        dl = [x for p in vale for x in p]
        if len(dl) >= SEM_MACRO_PTS:
            pts = nos_periodos(tr, vale)
            cob = cobertura(lin, {"": pts}, vel_max=VEL_COLETA)
            if cob and cob >= cmin:
                return cob, pts, dl
    return None


def fim_da_noite(P, vira, na_gar):
    """Até quando o rastreador ainda é do turno da noite anterior: caminhão na rua às 04h, sem ter passado pela garagem desde as
    02h, continua na noite até entrar na garagem ou parar 30 min. None: às 04h ele não estava trabalhando. P: pontos desde as 02h."""
    antes = [x for x in P if x[0] < vira]
    if any(na_gar(x[1]) for x in antes) or not any(x[2] > 3 and (vira - x[0]).total_seconds() <= 3600 for x in antes):
        return None
    ult, par = antes[-1][0], max(x[0] for x in antes if x[2] > 3)   # par: desde quando está parado
    for t, q, vel in P[len(antes):]:
        if na_gar(q) or (t - ult).total_seconds() >= 1800 or (vel <= 3 and (t - par).total_seconds() >= 1800):
            return t
        ult = t
        par = t if vel > 3 else par
    return ult + dt.timedelta(seconds=1)


MANHA_SEGUINTE = lambda dia: dt.datetime.fromisoformat(dia) + dt.timedelta(hours=22)   # cidade sem turno da noite: daí em diante, setor da manhã é a coleta do dia seguinte


def de_manha(o):
    return norm(o.get("turno")) in ("MATUTINO", "MANHA")


def tem_noturno(linhas):
    """A grade tem setor da cidade no turno da noite (em Valparaíso ele se chama INTEGRAL)."""
    return any(re.search("NOTURN|INTEGRAL", norm(y.get("Turno")) + norm(y.get("Setor"))) for y in linhas if da_cidade(y.get("MacroSetor"), y.get("Setor")))


def turnos_da_grade(linhas):
    """{setor: turno} da grade inteira de um dia, com a regra do painel: o turno pode estar só em outra linha do setor, e cada cidade
    chama o turno do seu jeito."""
    L = [y for y in linhas if y.get("Setor") and da_cidade(y.get("MacroSetor"), y.get("Setor"))]
    rot, campo, out = rotulos_turno(L), {}, {}
    for y in L:
        if norm(y.get("Turno") or ""):
            campo.setdefault(codigo(y["Setor"]), y["Turno"])
    for y in L:
        c = codigo(y["Setor"])
        if not out.get(c):
            out[c] = TURNO_FIXO.get(CID.get("slug"), {}).get(c) or turno_cidade(turno_do_setor(dict(y, Turno=campo.get(c)), rot))
    return out


def passam_adiante(hoje, amanha):
    """Setores da manhã que o dia seguinte recebe quando a macro foi aberta na véspera, a partir das 22h: os da grade dele, se
    nenhum dos dois dias tem turno da noite. Os dois dias perguntam aqui: a coleta conta num só."""
    if tem_noturno(hoje) or tem_noturno(amanha):
        return set()
    th = turnos_da_grade(hoje)
    return {c for c, x in turnos_da_grade(amanha).items() if de_manha({"turno": x or th.get(c)})}


def linhas_da_coleta(dia, antes, hoje, depois):
    """Linhas da grade do dia (hoje) com os pesos e os apontamentos das coletas que contam nele. A coleta que a INLOG guardou na agenda
    da véspera (antes) entra, e a do dia seguinte que ficou nesta sai (depois; None: o dia ainda está em andamento, nada sai)."""
    def adiantadas(d, g, g2):   # linhas da grade g, do dia d, com coleta do dia seguinte (grade g2)
        d2 = (dt.date.fromisoformat(d) + dt.timedelta(days=1)).isoformat()
        cods = turnos = None
        for y in g:
            if not da_cidade(y.get("MacroSetor"), y.get("Setor")):
                continue
            a = (grade_em_brasilia(y).get("DisplayDataInicioAtividade") or "").strip()
            no_outro, h = a.startswith(d2[8:10] + "/" + d2[5:7]), a[6:11]
            if not no_outro and not (a.startswith(d[8:10] + "/" + d[5:7]) and h >= "22:00"):
                continue
            if cods is None:
                cods, turnos = passam_adiante(g, g2), turnos_da_grade(g2)
            c = codigo(y.get("Setor"))
            if no_outro and h >= "04:00":   # no dia seguinte já começado, em qualquer cidade, se a hora serve ao turno do setor
                if c in turnos and int(h[:2]) >= INICIO_TURNO.get(turnos[c] or "", 0) - 5:
                    yield y
            elif c in cods:
                yield y
    vespera = (dt.date.fromisoformat(dia) - dt.timedelta(days=1)).isoformat()
    vai = [] if depois is None else list(adiantadas(dia, hoje, depois))
    return [y for y in hoje if da_cidade(y.get("MacroSetor"), y.get("Setor")) and not any(y is z for z in vai)] + list(adiantadas(vespera, antes, hoje))


def horas_do_dia(o):
    """Manhã que começou de madrugada (cedo: hora em que o caminhão entrou no setor): o dia do painel vai das 04h às 04h, e hora de
    antes disso cairia no fim do turno. O percurso fica inteiro, as horas de entrada e de saída da garagem passam a 04:00, e a
    verdadeira da garagem fica em scedo. Depois de tudo pronto: até lá valem as horas verdadeiras."""
    no_dia = lambda h: "04:00" if h and (h < "04:00" or h >= "22:00") else h
    o["entrada"] = no_dia(o.get("entrada"))
    if o.get("saida") and no_dia(o["saida"]) != o["saida"]:
        o["scedo"], o["saida"] = o["saida"], "04:00"
    if o.get("ini"):
        o["ini"][2] = no_dia(o["ini"][2])
    for g in o.get("gps") or []:   # [caminhão, início, fim, pontos, segundos desde a meia-noite do dia]
        seg = [int(x, 36) for x in g[4].split(",") if x]
        if seg and seg[0] < 14400:
            g[1] = "04:00"
            if sum(seg) < 14400:
                g[2] = "04:00"


def gps_sem_controle(s, dia, o, ocupado=None, min_cob=20, min_pts=120, hoje=False, frota=None, gar=None, noite=None, tem_noite=True, adiante=()):
    """Setor sem controle na INLOG (aparece como AGUARDANDO 0%): procura no GPS os veículos que coletaram nele
    (passagens perto do setor, devagar, dentro do polígono). Se achar, o setor vira "realizado pelo GPS".
    Hoje: basta o caminhão estar coletando no setor agora (10 min ou mais, a maior parte dos pontos lentos dos
    últimos 40 min dentro dele), mesmo que a INLOG mostre o setor zerado ou o caminhão num controle "INEXISTENTE".
    noite: {caminhão: até quando ele ainda estava no turno da noite anterior}.
    tem_noite: a cidade tem turno da noite; na que não tem, o setor da manhã conta desde a meia-noite.
    adiante: setores cuja manhã seguinte, aberta a partir das 22h, conta no dia seguinte (passam_adiante)."""
    if not urls_passagens(o, dia):
        return
    resp = passagens(s, o, dia, MAX_CAIXAS)   # em volta da rota (o polígono pode ter partes longe)
    jan0, jan1 = dia_operacional(dia)
    if tem_noite or not de_manha(o):
        jan0 = max(jan0, MADRUGADA(dia))   # sem controle na INLOG: o GPS de antes das 04h é o fim do turno da noite anterior
    else:
        jan0 = dt.datetime.fromisoformat(dia)
    if o["s"] in adiante:
        jan1 = MANHA_SEGUINTE(dia)
    por_v, n_ocup, outros = {}, {}, set()
    for blk in resp:
        for h in blk.get("Historico") or []:
            v = h.get("Identificador") or blk.get("IdentificadorVeiculo") or "?"
            iv = re.sub(r"[^0-9A-Z]", "", norm(v))
            pref = re.fullmatch(r"([A-Z]{2,3})\d{2,3}", iv)
            if frota and iv not in frota and not (pref and pref.group(1) in {m.group(1) for m in (re.fullmatch(r"([A-Z]{2,3})\d{2,3}", f) for f in frota) if m}):
                outros.add(v)
                continue   # veículo que não é caminhão de coleta da cidade (carro de apoio, outra operação etc.)
            t = dt.datetime.fromisoformat(h["DataHora"][:19])
            if not (max(jan0, (noite or {}).get(iv, jan0)) <= t < jan1):
                continue
            if ocupado and ocupado(v, t, (h["Latitude"] / 1e6, h["Longitude"] / 1e6), o["s"]):
                n_ocup[v] = n_ocup.get(v, 0) + 1
                continue   # nesse minuto o caminhão tinha controle de outro setor na INLOG e o GPS mostra que estava nele
            por_v.setdefault(v, {})[t] = ((h["Latitude"] / 1e6, h["Longitude"] / 1e6), h.get("Velocidade") or 0)
    # ponto no raio da garagem nunca é coleta no setor: caminhão estacionado na garagem (colada no setor 3005) não é apoio
    no_setor = lambda q: not (gar and dist_m(q, gar) <= RAIO_GARAGEM) and (any(dentro(q, r) for r in o["ring"]) if o["ring"] else True)
    escolhidos = {}
    if hoje and CID.get("slug") == "trindade":   # diagnóstico: quem passou pelo setor hoje
        res = sorted(((v, len(d), sum(1 for q, vel in d.values() if vel <= 25 and no_setor(q)), max(d).strftime("%H:%M"), n_ocup.get(v, 0))
                      for v, d in por_v.items()), key=lambda x: -x[2])[:5]
        print("   ", o["s"], "passagens hoje:", len(resp), "blocos ·", "polígono" if o["ring"] else "sem polígono", "·",
              ", ".join("%s %d pts/%d lentos no setor/último %s/%d ocupados" % x for x in res) or "ninguém", "· fora da frota:", len(outros), "veículos")
    agora = dt.datetime.now(TZ).replace(tzinfo=None)
    for v, d in por_v.items():
        tr = [(t, q, vel) for t, (q, vel) in sorted(d.items())]
        per = [p for p in periodos_coleta([x for x in tr if x[2] <= 25 and no_setor(x[1])]) if (p[-1][0] - p[0][0]).total_seconds() >= 600]
        dentro_lento = [x for p in per for x in p]   # só períodos seguidos de 10 min ou mais coletando no setor
        if len(dentro_lento) < (10 if hoje else min(min_pts, SEM_MACRO_PTS) if dia >= DUPLA_DESDE else min_pts):
            continue
        tr = nos_periodos(tr, per)   # o que o caminhão fez fora desses períodos (outro turno, só passando) não é deste setor
        span = sum((p[-1][0] - p[0][0]).total_seconds() for p in per)
        cob = cobertura(o["lin"], {v: tr}, vel_max=VEL_COLETA)
        ok, sem = bool(cob and cob >= min_cob and len(dentro_lento) >= (30 if hoje else min_pts)), None
        if not ok and dia >= DUPLA_DESDE and o["ring"]:   # coletou um pedaço e já saiu: o setor continua aparecendo
            sem = coleta_sem_macro(o["lin"], tr, per)
            ok = bool(sem) and len(sem[2]) >= .5 * sum(x[2] <= 25 and not (gar and dist_m(x[1], gar) <= RAIO_GARAGEM) for x in sem[1])
        dom = None
        if hoje and not ok and span >= 600:   # coletando no setor agora?
            fim = tr[-1][0]
            rec = [x for x in tr if x[2] <= 25 and (fim - x[0]).total_seconds() <= 2400]
            dom = sum(1 for x in rec if no_setor(x[1])) / len(rec) if rec else 0
            ok = bool(cob and cob >= (3 if o["ring"] else 10) and dom >= .5 and (agora - fim).total_seconds() <= 1800)
        print("   ", o["s"], "sem controle na INLOG · GPS de", v, ":", cob, "% da rota,", len(dentro_lento), "pontos coletando no setor",
              "· %d min" % (span // 60), "· agora %d%% no setor" % (dom * 100) if dom is not None else "", "→ entra" if ok else "→ não entra")
        if ok:
            escolhidos[v] = sem[1:] if sem and dom is None else (tr, dentro_lento)
    if escolhidos:
        marca_gps(o, escolhidos, dia, hoje, no_setor)
        zero = min(dl[0][0] for _, dl in escolhidos.values())
        if zero < MADRUGADA(dia):
            o["cedo"] = zero.strftime("%H:%M")


def marca_gps(o, escolhidos, dia, hoje, no_setor):
    """Setor realizado sem macro aberta: o que o painel mostra sai do rastreador. escolhidos: {caminhão: (pontos nos períodos
    de coleta, pontos lentos dentro do setor)}."""
    o["sit"], o["fonte"] = "GPS", "gps"
    o["veic"] = sorted(escolhidos)
    o["pgps"] = cobertura(o["lin"], {v: tr for v, (tr, _) in escolhidos.items()})
    p0 = min((dl[0] for _, dl in escolhidos.values()), key=lambda x: x[0])
    o["entrada"] = p0[0].strftime("%H:%M")
    o["ini"] = [round(p0[1][0], 5), round(p0[1][1], 5), o["entrada"]]
    o["gps"], km, t_fim, ult, coleta = [], 0, None, None, {}
    for v, (tr, dl) in escolhidos.items():
        a, b = dl[0][0], dl[-1][0]
        seg = [x for x in tr if a <= x[0] <= b]
        km += sum(dist_m(p[1], q[1]) for p, q in zip(seg, seg[1:]) if (q[0] - p[0]).total_seconds() <= 180 and no_setor(p[1]) and no_setor(q[1])) / 1000
        coleta[v] = seg
        t_fim = b if t_fim is None or b > t_fim else t_fim
        if ult is None or tr[-1][0] > ult[0]:
            ult = tr[-1]
        o["gps"].append([v, a.strftime("%H:%M"), b.strftime("%H:%M"), *rastro_com_hora([(x[0], x[1]) for x in seg], dia)])
    o["dist"] = round(km, 1)
    o["vel"] = vel_media(*coleta_no_setor(coleta, no_setor))
    o["fim_gps"] = t_fim.strftime("%H:%M")
    o["pos"], o["ult"] = [ult[1][0], ult[1][1]], ult[0].strftime("%d/%m %H:%M")
    if hoje:
        trv = {v: tr for v, (tr, _) in escolhidos.items()}
        o["vivo"] = ao_vivo(trv)
        if o["pgps"] is not None and o["pgps"] < 95:
            try:
                o.update(previsao(o["lin"], trv, o["pgps"]))
            except Exception as e:
                print("  previsão", o["s"], "falhou:", e)


def idv(v):
    """Placa ou número do caminhão escrito de um jeito só ("VAL - 07" -> "VAL07")."""
    return re.sub(r"[^0-9A-Z]", "", norm(v))


def servicos(m):
    """Macrossetor ou operação de serviços especiais (cata-treco, por exemplo): não é rota domiciliar."""
    return any(k in norm(m) for k in ("SERVICO", "ESPECIA"))


def caminhoes_grade(grades):
    """{identificador: código na INLOG} dos caminhões da cidade nas grades. Quem está sem macro aberta vem num registro
    "INEXISTENTE", sem setor: a cidade dele sai da operação ("TRINDADE GO - DOMICILIAR - AO - 017")."""
    out = {}
    for x in (x for g in grades for x in g):
        if not x.get("Veiculo") or not x.get("CodigoVeiculo") or servicos(x.get("Operacao")):
            continue
        m, op = norm(x.get("MacroSetor")), norm(x.get("Operacao"))
        if da_cidade(m) or (("INEXISTENTE" in m or servicos(m)) and any(re.match(re.escape(CID["chave"]) + r"\b", y) for y in (op, m))):   # com a macro de serviços aberta, vale o que ele fez antes dela
            out.setdefault(x["Veiculo"], x["CodigoVeiculo"])
    return out


def fora_da_programacao(s, dia, setores, cams, catalogo, aneis_de, ocupado, nome_ctrl, gar, ater, hoje, espera=(), servico=None, tem_noite=True, adiante=()):
    """Caminhões coletando sem macro aberta em setor que não está na grade do dia (Timóteo 1004, 30/12/2026: na INLOG o caminhão
    aparecia em "INEXISTENTE", e metade do setor foi feita). Lê o rastreador completo de cada caminhão da cidade, tira o tempo em
    que ele fazia o setor da macro dele e procura períodos de coleta dentro dos outros setores da cidade.
    - 10 min ou mais seguidos, 15 min ou mais no total, a maior parte dos pontos lentos no setor e o que coleta_sem_macro pede;
    - área que também é de um setor da grade de hoje não conta: a coleta é dele;
    - o fim do turno da noite anterior não conta (fim_da_noite; só na cidade que tem esse turno, tem_noite), nem o que veio depois de abrir a macro de serviços especiais
      (servico: {caminhão: hora}).
    Devolve {"S": setores prontos para o painel, "c": códigos de espera em que já há caminhão coletando antes da hora do turno,
    "n": {caminhão: até quando estava no turno da noite anterior}, "f": caminhões de que a INLOG não mandou o rastreio, ou a rota do setor que eles faziam}."""
    res = {"S": [], "c": [], "n": {}, "f": []}
    jan0, jan1 = max(dia_operacional(dia)[0], MADRUGADA(dia)), dia_operacional(dia)[1]
    if hoje:
        jan1 = min(jan1, dt.datetime.now(TZ).replace(tzinfo=None))
    if not cams or jan1 <= jan0:
        return res
    gmt = lambda t: t.replace(tzinfo=TZ).astimezone(dt.timezone.utc).strftime("%Y-%m-%d%%20%H:%M:%S")
    urls = {v: HISTV.format(v=cv, a=gmt(dia_operacional(dia)[0]), b=gmt(jan1)) for v, cv in cams.items()}
    buscar_varios(s, list(urls.values()), n=6)
    buscar_varios(s, list(urls.values()), n=3, timeout=30)   # só o que não veio
    na_gar = lambda q: bool(gar and dist_m(q, gar) <= RAIO_GARAGEM)
    fechar = lambda an: [list(r) + [r[0]] for r in an or [] if len(r) > 2]
    caixa = lambda an: (min(p[0] for r in an for p in r), max(p[0] for r in an for p in r), min(p[1] for r in an for p in r), max(p[1] for r in an for p in r)) if an else None
    dentro_de = lambda q, an, cx: bool(cx) and cx[0] <= q[0] <= cx[1] and cx[2] <= q[1] <= cx[3] and any(dentro(q, r) for r in an)
    prog = [(an, caixa(an)) for an in (fechar(o.get("ring")) for o in setores) if an]
    rings = {o["s"]: fechar(o.get("ring")) for o in setores}
    cand, cedo = {}, set()
    for v, u in urls.items():
        try:
            if u not in _RESP:
                _CONS["f"] += 1   # no fechamento, o dia já guardado não é trocado por um sem este caminhão
                raise RuntimeError("sem resposta")
            pts = {dt.datetime.fromisoformat(p["DataHora"][:19]): ((p["Latitude"] / 1e6, p["Longitude"] / 1e6), p.get("Velocidade") or 0)
                   for p in pegar_lista(s, u) if p.get("Latitude") and p.get("DataHora")}
        except (SystemExit, Exception):   # um caminhão sem resposta não esconde o que os outros fizeram
            res["f"].append(v)
            continue
        tr = [(t, q, vel) for t, (q, vel) in sorted(pts.items())]
        noite = fim_da_noite(tr, jan0, na_gar) if tem_noite else None
        if noite:
            res["n"][idv(v)] = noite.isoformat()
        tr = [x for x in tr if max(jan0, noite or jan0) <= x[0] < min(jan1, (servico or {}).get(v, jan1)) and not ocupado(nome_ctrl.get(idv(v), v), x[0], x[1], None)]
        lentos = [x for x in tr if x[2] <= 25 and not na_gar(x[1]) and not (ater and dist_m(x[1], ater) <= RAIO_ATERRO)]

        def periodos(an):
            cx = caixa(an)
            return [p for p in periodos_coleta([x for x in lentos if dentro_de(x[1], an, cx)]) if (p[-1][0] - p[0][0]).total_seconds() >= 600
                    and vel_pontos(nos_periodos(tr, [p])) <= SEM_MACRO_VEL[1]]
        cedo |= {c for c in espera if rings.get(c) and periodos(rings[c])}
        for c in catalogo:
            an = fechar(aneis_de(c))
            per = periodos(an)
            if c in adiante:
                per = [p for p in per if p[0][0] < MANHA_SEGUINTE(dia)]
            dl = [x for p in per for x in p]
            if len(dl) < SEM_MACRO_PTS or sum((p[-1][0] - p[0][0]).total_seconds() for p in per) < 900:
                continue
            if len(dl) < .5 * len(nos_periodos(lentos, per)) or sum(any(dentro_de(x[1], *a) for a in prog) for x in dl) > .7 * len(dl):
                continue
            cand.setdefault(c, {})[v] = (nos_periodos(tr, per), per)
    achados = []
    buscar_varios(s, [PLANO.format(c=catalogo[c]["CodigoSetor"], d=dia) for c in cand])
    for c, vs in cand.items():
        cod, melhor = catalogo[c]["CodigoSetor"], None
        try:
            D = [dias_da_rota(r) for r in pegar_lista(s, PLANO.format(c=cod, d=dia))]
            # setor com uma rota para cada dia da semana, nenhuma de hoje: vale a que o caminhão mais cobriu, e não a soma de todas
            for so in range(len(D)) if len(D) > 1 and all(D) and not any(dt.date.fromisoformat(dia).weekday() in d for d in D) else [None]:
                lin, _, nomes, dsl, _ = rota_inlog(s, cod, dia, False, so=so)
                bons = {v: r for v, r in ((v, coleta_sem_macro(lin, *a)) for v, a in vs.items()) if r} if lin else {}
                if bons and (melhor is None or max(r[0] for r in bons.values()) > melhor[0]):
                    melhor = (max(r[0] for r in bons.values()), c, {v: r[1:] for v, r in bons.items()}, lin, nomes, dsl)
        except (SystemExit, Exception) as e:
            print("  rota", c, "fora da programação falhou:", type(e).__name__)
            res["f"] += list(vs)
            continue
        if melhor:
            achados.append(melhor)
    usados = {}
    for _, c, vs, lin, nomes, dsl in sorted(achados, key=lambda a: -a[0]):   # setores com área em comum: a mesma coleta conta uma vez, no que ela mais cobriu
        vs = {v: (tr, dl) for v, (tr, dl) in vs.items() if sum(x[0] in usados.get(v, ()) for x in dl) <= .5 * len(dl)}
        if not vs:
            continue
        for v, (_, dl) in vs.items():
            usados.setdefault(v, set()).update(x[0] for x in dl)
        an = fechar(aneis_de(c)); cx = caixa(an); x = catalogo[c]
        o = {"s": c, "turno": TURNO_FIXO.get(CID.get("slug"), {}).get(c) or turno_cidade(turno_do_setor(x)), "sit": "AGUARDANDO", "pct": 0, "ult": None, "pos": None, "veic": [],
             "entrada": None, "dist": 0, "vel": None, "stop": 0, "par": [], "lin": lin, "rotas": nomes, "dsl": dsl, "ring": [[[round(a, 5), round(b, 5)] for a, b in r[:-1]] for r in an], "fp": 1}
        marca_gps(o, vs, dia, hoje, lambda q: not na_gar(q) and dentro_de(q, an, cx))
        res["S"].append(o)
    res["c"] = sorted(cedo)
    return res


APOIOS = [0, 0]   # setores com apoio achado pelo GPS / com rastreio completo do caminhão (só a contagem vai para o log público)


def apoio_gps(s, dia, o, frota, gar, ocupado, ater=None, adiante=()):
    """GPS do rastreador dos caminhões (passagens da INLOG perto do setor) num setor que tem controle na INLOG. Só entram
    períodos seguidos de coleta: pontos lentos dentro do setor com até 5 min entre um e outro. Pontos soltos ao longo do
    dia (o caminhão atravessando o setor em outro turno) não entram: antes eles punham setor diurno "em execução" de noite.
    - caminhão do próprio setor (tem controle dele): entram os períodos de 2 min ou mais encostados no controle (até 1 h
      antes ou depois dele ou de outro período já aceito), sem passar pela garagem no meio. É a coleta feita antes de
      abrir o controle ou depois de fechar; a de outro turno, horas depois, não é deste setor.
    - caminhão da frota sem controle desse setor (apoio): entram os períodos de 15 min ou mais (30 pontos ou mais), se a
      maior parte dos pontos lentos do período está no setor e eles cobrem pelo menos 5% da rota.
    Devolve [(veículo, pontos nos períodos, (início, fim), últimos pontos do dia, é do setor pela INLOG)]."""
    if not urls_passagens(o, dia) or not o.get("ring"):
        return []
    idv = lambda v: re.sub(r"[^0-9A-Z]", "", norm(v))
    ja = {idv(v) for v in o["veic"]}
    pref = {m.group(1) for m in (re.fullmatch(r"([A-Z]{2,3})\d{2,3}", f) for f in frota) if m}
    na_gar = lambda q: bool(gar and dist_m(q, gar) <= RAIO_GARAGEM)
    no_setor = lambda q: not na_gar(q) and any(dentro(q, r) for r in o["ring"])
    jan0, jan1 = dia_operacional(dia)
    if o["s"] in adiante:   # a manhã seguinte, aberta a partir das 22h, conta no dia dela
        jan1 = MANHA_SEGUINTE(dia)
    por_v, inl = {}, set()
    for blk in passagens(s, o, dia):   # uma caixa em volta do centro da rota (mais caixas aqui deixavam a coleta lenta; setor sem controle usa até MAX_CAIXAS)
        for h in blk.get("Historico") or []:
            v = h.get("Identificador") or blk.get("IdentificadorVeiculo") or "?"
            iv = idv(v); m = re.fullmatch(r"([A-Z]{2,3})\d{2,3}", iv)
            if iv in ja:
                inl.add(v)
            elif not (iv in frota or (m and m.group(1) in pref)):
                continue   # não é caminhão de coleta da cidade
            t = dt.datetime.fromisoformat(h["DataHora"][:19])
            if not (jan0 <= t < jan1):
                continue
            p = (h["Latitude"] / 1e6, h["Longitude"] / 1e6)
            if ocupado and ocupado(v, t, p, o["s"]):
                continue
            por_v.setdefault(v, {})[t] = (p, h.get("Velocidade") or 0)
    ctrl = {idv(k): x for k, x in (o.get("_tr") or {}).items()}   # início e fim do rastreio do controle de cada caminhão do setor
    gv = {idv(k): x for k, x in (o.get("_gv") or {}).items()}     # saída e retorno à garagem de cada um (quando o GPS mostra)
    hora = dt.timedelta(hours=1)
    achados = []
    for v, d in por_v.items():
        tr = [(t, q, vel) for t, (q, vel) in sorted(d.items())]
        per = periodos_coleta([x for x in tr if x[2] <= 25 and no_setor(x[1])])
        tail = [x for x in tr if (tr[-1][0] - x[0]).total_seconds() <= 900]
        if v in inl and idv(v) in ctrl:   # caminhão do setor: o que ele coletou encostado no controle
            a, b = ctrl[idv(v)]
            g0, g1 = gv.get(idv(v)) or (None, None)
            cand = [p for p in per if len(p) >= 5 and (p[-1][0] - p[0][0]).total_seconds() >= 120
                    and not (g0 and p[-1][0] < g0) and not (g1 and p[0][0] > g1)]
            bons, mudou = [], True
            while mudou:
                mudou = False
                for p in cand:
                    if not any(p is q for q in bons) and p[-1][0] >= a - hora and p[0][0] <= b + hora:
                        bons.append(p); a, b = min(a, p[0][0]), max(b, p[-1][0]); mudou = True
            if bons:
                bons.sort(key=lambda p: p[0][0])
                achados.append((v, nos_periodos(tr, bons), (bons[0][0][0], bons[-1][-1][0]), tail, True))
            continue
        bons = [p for p in per if len(p) >= 30 and (p[-1][0] - p[0][0]).total_seconds() >= 900 and p[-1][0] >= MADRUGADA(dia)]
        if not bons:
            continue
        win = nos_periodos(tr, bons)
        lentos = [x for x in win if x[2] <= 25 and not na_gar(x[1]) and not (ater and dist_m(x[1], ater) <= RAIO_ATERRO)]
        part = sum(len(p) for p in bons) / max(1, len(lentos))   # parado na garagem ou no aterro no meio não conta contra
        cob = cobertura(o["lin"], {v: win}, vel_max=VEL_COLETA) if part >= .4 else None
        print("   ", o["s"], "apoio pelo GPS?", v, sum(len(p) for p in bons), "pontos lentos no setor em", len(bons), "período(s) · %d%% do tempo no setor" % (part * 100), "·", cob, "% da rota",
              "→ entra" if cob and cob >= 5 else "→ não entra")
        if cob and cob >= 5:
            achados.append((v, win, (bons[0][0][0], bons[-1][-1][0]), tail, v in inl))
    return achados


def aplicar_apoio(o, achados, dia, at, gar=None):
    """Junta ao setor o rastreio completo dos caminhões dele e os de apoio achados pelo GPS: rastreio no mapa,
    percentual pelo GPS, previsão e status."""
    trv = dict(o.get("_trv") or {})
    idv = lambda v: re.sub(r"[^0-9A-Z]", "", norm(v))
    m24 = lambda hm: None if not hm else (int(hm[:2]) * 60 + int(hm[3:5])) + (1440 if hm < "04:00" else 0)
    for e in achados:
        v, win, (ta, tb), tail = e[:4]
        if len(e) > 4 and e[4]:   # caminhão do setor: rastreio do controle + rastreador do caminhão
            v = next((k for k in trv if idv(k) == idv(v)), v)   # mesmo caminhão com o nome escrito do jeito do controle
            junto = sorted({x[0]: x for x in list(trv.get(v) or []) + list(win)}.values(), key=lambda x: x[0])
            trv[v] = junto
            u = [(x[0], x[1]) for x in junto]
            while gar and u and dist_m(u[0][1], gar) <= RAIO_GARAGEM:
                u.pop(0)
            while gar and u and dist_m(u[-1][1], gar) <= RAIO_GARAGEM:
                u.pop()
            if len(u) > 1:
                novo = [v, u[0][0].strftime("%H:%M"), u[-1][0].strftime("%H:%M"), *rastro_com_hora(u, dia)]
                i = next((i for i, g in enumerate(o.get("gps") or []) if idv(g[0]) == idv(v)), None)
                if i is None:
                    o.setdefault("gps", []).append(novo)
                else:
                    o["gps"][i] = novo
            o.setdefault("trk", []).append(v)
            continue
        o["veic"].append(v)
        o.setdefault("apgps", []).append(v)
        o.setdefault("gps", []).append([v, ta.strftime("%H:%M"), tb.strftime("%H:%M"), *rastro_com_hora([(x[0], x[1]) for x in win], dia)])
        trv[v] = win
        if at == "final":
            continue
        o.setdefault("vivo", []).extend(ao_vivo({v: tail}))
        if m24(tb.strftime("%H:%M")) > (m24(o.get("uset")) or -1):   # o apoio é quem esteve no setor por último
            o["uset"] = tb.strftime("%H:%M")
            if (tail[-1][0] - tb).total_seconds() <= 300:   # e continua lá
                o["zf"], o["pos"], o["ult"] = "setor", [round(tail[-1][1][0], 5), round(tail[-1][1][1], 5)], tail[-1][0].strftime("%d/%m %H:%M")
        if m24(tail[-1][0].strftime("%H:%M")) > (m24(o.get("ugps")) or -1):
            o["ugps"] = tail[-1][0].strftime("%H:%M")
    if o.get("lin"):
        am = []
        o["pgps"] = cobertura(o["lin"], trv, amostra=am)
        if at == "final" or o["sit"] not in ("ATIVO", "AGUARDANDO"):
            o.update(ruas_faltando(am))
        if at != "final":
            o.pop("ritmo", None); o.pop("eta", None)
            if o["pgps"] is not None and o["pgps"] < 95:
                try:
                    o.update(previsao(o["lin"], trv, o["pgps"]))
                except Exception as e:
                    print("  previsão", o["s"], "falhou:", e)


def dentro(pt, anel):
    y, x = pt; ok = False
    for i in range(len(anel)):
        y1, x1 = anel[i]; y2, x2 = anel[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            ok = not ok
    return ok


ASSIN_ROTA = {}   # (cidade, código do setor na INLOG, dia consultado) -> assinatura da rota planejada consultada nesta execução


def assin_rota(rotas):
    """Assinatura da rota planejada do setor (todas as rotas dele, de todos os dias da semana): trechos, pontos e
    pontos de controle. Muda quando alguém edita a rota (as macros) na INLOG."""
    itens = []
    for r in rotas or []:
        pac = sorted({str(p.get("CodigoTrecho")) for p in r.get("Pacmans") or []})
        trs = [[str(t.get("Codigo")), [[q.get("Latitude"), q.get("Longitude")] for q in sorted(t.get("SetorRotaTrechoPonto") or [], key=lambda q: q.get("Sequencia") or 0)]]
               for t in sorted(r.get("SetorRotaTrecho") or [], key=lambda x: x.get("Sequencia") or 0)]
        itens.append(json.dumps([r.get("Descricao") or "", pac, trs], default=str))
    return hashlib.sha1("|".join(sorted(itens)).encode()).hexdigest()[:12]


def assin_pct(linhas):
    """Assinatura dos percentuais da grade de um dia na cidade (maior percentual de cada setor). Muda quando a INLOG
    recalcula o percentual de um dia já fechado (rota editada, controle fechado depois)."""
    mx = {}
    for x in linhas:
        c = codigo(x.get("Setor"))
        mx[c] = max(mx.get(c, 0), x.get("PorcentagemRound") or 0)
    return hashlib.sha1(json.dumps(sorted(mx.items())).encode()).hexdigest()[:12]


ROTA_ALTERADA_DIAS = 30   # rota editada na INLOG: os dias fechados dos últimos N dias da cidade são refeitos com a rota nova


def arq_rotas():
    return os.path.join(AQUI, "..", "docs", "c", CID["slug"], "rotas.json")


def conferir_rotas(dia):
    """Compara a rota planejada de cada setor consultada agora com a da última vez (guardada no ramo dados, para valer
    de um job para o outro). Setor com rota editada na INLOG: marca os dias fechados recentes da cidade para refazer."""
    meus = {k[1]: v for k, v in ASSIN_ROTA.items() if k[0] == CID["slug"] and k[2] == dia}   # só a rota consultada para hoje
    if not meus:
        return 0
    try:
        if os.path.exists(arq_rotas()):
            antes = json.load(open(arq_rotas()))
        else:
            repo = os.environ.get("GITHUB_REPOSITORY", "torrelimpagyn/trindade-coleta")
            r = requests.get("https://raw.githubusercontent.com/%s/dados/c/%s/rotas.json?t=%d" % (repo, CID["slug"], time.time()), timeout=15)
            antes = r.json() if r.ok else {} if r.status_code == 404 else None
    except Exception:
        antes = None
    if antes is None:   # não deu para ler a anterior: não compara agora (evita refazer tudo à toa)
        return 0
    vistas = lambda v: [v] if isinstance(v, str) else list(v or [])   # últimas assinaturas do setor (a mais nova primeiro)
    mudou = [c for c, a in meus.items() if antes.get(c) and a not in vistas(antes[c])]
    novo = dict(antes)
    for c, a in meus.items():
        h = vistas(antes.get(c))
        if not h or h[0] != a:
            novo[c] = ([a] + [x for x in h if x != a])[:6]
    idx = indice_hist() if mudou else None   # antes de gravar: sem o índice, a edição fica para a próxima coleta
    if novo != antes:
        gravar_json(novo, arq_rotas(), sort_keys=True)
    if not mudou:
        return 0
    de = (dt.date.fromisoformat(dia) - dt.timedelta(days=ROTA_ALTERADA_DIAS)).isoformat()
    ate = (dt.date.fromisoformat(dia) - dt.timedelta(days=1)).isoformat()
    n = 0
    for d, v in idx["dias"].items():
        if de <= d < ate and situacao(v) in ("final", "vazio") and isinstance(v, dict) and not v.get("rf"):
            v["rf"], v["tv"] = 1, 0
            n += 1
    if n:
        salvar_indice(idx, dia)
        acordar_fundo()
    print("rotas editadas na INLOG: %d setores · %d dias da cidade marcados para refazer · 0 falhas" % (len(mudou), n))
    return n


def pacmans_coleta(L):
    """Pontos de controle que a INLOG conta no percentual: os do tipo DS. DM (aberto pela macro) e DN (deslocamento) também
    vêm na rota, mas a INLOG não os conta: com eles, a rota do painel tinha ruas que não são da coleta (Luziânia 3008: 50 km
    a mais em 70) e o percentual não batia. Sem o tipo, ou rota sem nenhum DS: valem todos."""
    L = [p for p in L or [] if isinstance(p, dict)]
    return [p for p in L if (p.get("Tipo") or "DS") == "DS"] or L


def dias_da_rota(r):
    """Dias da semana no nome da rota ("Rota- Quarta" -> {2}; "Rota- SEG/SEX" -> {0, 4}; sem dia -> vazio)."""
    n = (r.get("Descricao") or "").upper()
    for a, b in (("QUARTA", "QUA"), ("TERÇA", "TER"), ("TERCA", "TER"), ("QUINTA", "QUI"), ("SEGUNDA", "SEG"), ("SEXTA", "SEX"), ("SÁBADO", "SAB"), ("SABADO", "SAB")):
        n = n.replace(a, b)
    return {d for d, ks in DIAS.items() if any(k in n for k in ks)}


def rota_inlog(s, cod, dia, ativo, dia_semana=None, so=None):
    """Rota programada na INLOG. Devolve (trechos de coleta, % da INLOG nessa rota, nomes das rotas, trechos de passagem,
    se a rota é só uma parte das do setor: setor com uma rota para cada dia da semana).
    Trechos de coleta: os que têm ponto de controle ("pacman", ver pacmans_coleta), marcados com os que a própria INLOG já deu como cumpridos;
    são a base do percentual e do "falta coletar". Trechos de passagem: os da rota sem ponto de controle (saída da garagem,
    ida ao aterro, ligação entre ruas, rua que se passa de novo). Não entram no percentual (antes entravam, e setor feito
    por inteiro aparecia com 33%), mas vão para o mapa: a rota desenhada fica igual à da INLOG."""
    rotas, parte, nova = pegar_lista(s, PLANO.format(c=cod, d=dia)), False, (dia_semana or dia) >= DUPLA_DESDE   # dia antigo refeito: a rota como era lida
    try:
        ASSIN_ROTA[(CID.get("slug"), str(cod), dia)] = assin_rota(rotas)
    except Exception:
        pass
    if so is not None:
        rotas = [rotas[so]]
    if len(rotas) > 1:   # setor com rota por dia da semana (ex.: "Rota- Quarta", "Rota- SEG/SEX")
        wd = dt.date.fromisoformat(dia_semana or dia).weekday()
        hoje = [r for r in rotas if wd in dias_da_rota(r)]
        parte = 0 < len(hoje) < len(rotas)
        rotas = hoje or rotas
    det = [p for p in ((pegar_json(s, DETALHE.format(c=cod, d=dia)) or {}).get("Pacmans") if ativo else None) or [] if isinstance(p, dict)]
    feito = {}
    linhas, passa, tot, ok = [], [], 0, 0
    for r in rotas:
        P_ = pacmans_coleta(r.get("Pacmans")) if nova else r.get("Pacmans") or []
        com_pac, so_ds = {p.get("CodigoTrecho") for p in P_}, nova and any((p.get("Tipo") or "DS") == "DS" for p in P_)
        for p in det:
            k = p.get("CodigoTrecho")   # trecho só conta como feito se todos os pacmans dele foram cumpridos
            if k in com_pac and (not so_ds or (p.get("Tipo") or "DS") == "DS"):
                feito[k] = feito.get(k, True) and p.get("Cumprido") == "T"
        trechos = sorted(r.get("SetorRotaTrecho") or [], key=lambda x: x.get("Sequencia") or 0)
        for tr_ in trechos:   # a conta da INLOG: metros dos trechos cumpridos sobre os metros da rota
            if tr_.get("Codigo") in com_pac:
                m = tr_.get("Distancia") or 0
                tot += m; ok += m if feito.get(tr_.get("Codigo")) else 0
        atual, pts, ant = None, [], None
        for tr_ in trechos:
            k = tr_.get("Codigo")
            P = [[round(q["Latitude"] / 1e6, 5), round(q["Longitude"] / 1e6, 5)] for q in sorted(tr_.get("SetorRotaTrechoPonto") or [], key=lambda q: q.get("Sequencia") or 0)]
            if nova and len(P) == 1 and ant:   # Valparaíso: o trecho traz só o ponto final; ele começa onde o anterior terminou
                P = [ant, P[0]]
            ant = P[-1] if P else ant
            P = [q for i, q in enumerate(P) if i == 0 or q != P[i - 1]]
            if com_pac and k not in com_pac:   # trecho de passagem (rota sem nenhum ponto de controle: todos os trechos contam)
                if pts:
                    linhas.append([atual, pts]); atual, pts = None, []
                if len(P) > 1:
                    if passa and dist_m(passa[-1][-1], P[0]) <= 30:
                        passa[-1] += P[1:]
                    else:
                        passa.append(P)
                continue
            if not P:
                continue
            v = 1 if feito.get(k) else 0
            if pts and (v != atual or dist_m(pts[-1], P[0]) > 30):
                emenda = dist_m(pts[-1], P[0]) <= 30
                linhas.append([atual, pts]); pts = [pts[-1]] if emenda else []
            atual = v; pts += P
        if pts:
            linhas.append([atual, pts])
    passa = [[list(q) for q in simplificar([tuple(q) for q in p], 2)] for p in passa]
    return [l for l in linhas if len(l[1]) > 1], (round(100 * ok / tot, 1) if tot and (feito or not ativo) else None), [r.get("Descricao") for r in rotas], passa, parte


# ---------------------------------------------------------------- última coleta por rua
RAW_DADOS = "https://raw.githubusercontent.com/{repo}/dados/dados.enc.json"
EPOCA = dt.datetime(2026, 1, 1)
CELULA = 0.0003          # ~33 m
RAIO_RUA = 25            # metros entre o GPS e a rua
VEL_MAX = 25             # km/h: acima disso o caminhão está só passando


def minutos(t):
    return int((t - EPOCA).total_seconds() // 60)


def arq_consulta():
    return os.path.join(AQUI, "..", "docs", CID.get("raiz", "c/%s/" % CID.get("slug")) if CID else "", "consulta_dados.json")


def indice_ruas(ruas=None):
    if ruas is None:
        ruas = json.load(open(arq_consulta()))["streets"]
    cel = {}
    for idx, r in enumerate(ruas):
        for parte in (r[3] or "").split(";"):
            pts = dec(parte) if parte else []
            for a, b in zip(pts, pts[1:] or pts):
                n = max(1, int(dist_m(a, b) // 15))
                for k in range(n + 1):
                    p = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
                    cel.setdefault((round(p[0] / CELULA), round(p[1] / CELULA)), []).append((p[0], p[1], idx))
    return len(ruas), cel


def marcar(ult, cel, pontos):
    for t, la, lo, v in pontos:
        if v > VEL_MAX:
            continue
        m = minutos(t); c0 = (round(la / CELULA), round(lo / CELULA))
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for pla, plo, idx in cel.get((c0[0] + di, c0[1] + dj), ()):
                    if m > ult[idx] and dist_m((la, lo), (pla, plo)) <= RAIO_RUA:
                        ult[idx] = m


def arq_ruas():
    """Base com a data da última coleta de cada rua, pelo nome (criptografada, publicada no ramo dados)."""
    return os.path.join(AQUI, "..", "docs", "c", CID["slug"], "ruas.enc.json")


def versao_ruas(nomes):
    """Identifica a lista de ruas (que ruas e em que ordem)."""
    return hashlib.sha256("\n".join(nomes).encode()).hexdigest()[:12]


def ler_ruas(arq, url, nomes, esperas=(0,)):
    """Datas das ruas guardadas num arquivo da cidade: o desta máquina ou, na primeira coleta da execução, o publicado.
    Devolve (lista na ordem de nomes ou None, leu). Não leu: o arquivo não abriu agora, e ninguém grava por cima dele."""
    try:
        if os.path.exists(arq):
            e = json.load(open(arq))
        else:
            for espera in esperas:
                time.sleep(espera)
                r = requests.get(url + "?t=%d" % (time.time() * 1000), timeout=30)
                if r.status_code != 404:
                    break
            if r.status_code == 404:   # a cidade ainda não tem esse arquivo
                return None, True
            r.raise_for_status()
            e = r.json()
        d = json.loads(decifrar(e, senhas_abrir())[0]); ult = d.get("ruas")
        soma = 0 if d.get("hb") else desvio_fuso()   # hb: datas já em Brasília
        if isinstance(ult, dict):   # base: cada data está com o nome da sua rua
            return [ult[x] + soma if ult.get(x) else 0 for x in nomes], True
        # painel: as datas estão na ordem da lista com que ele foi feito; se ela mudou, seriam as datas de outras ruas
        serve = isinstance(ult, list) and len(ult) == len(nomes) and d.get("lista", versao_ruas(nomes)) == versao_ruas(nomes)
        return ([v + soma if v else v for v in ult] if serve else None), True
    except Exception as ex:
        print("datas das ruas: falhou (%s)" % type(ex).__name__)
        return None, False


def gps_do_dia(s, dia):
    pts = []
    g = pegar_json(s, GRID.format(d=dia))
    cods = {y["CodigoSetor"] for y in g["Data"]["Data"] if da_cidade(y.get("MacroSetor"), y.get("Setor")) and y.get("Controle") and y.get("CodigoSetor")}
    for cod in cods:
        for c in pegar_json(s, ROTA.format(c=cod, d=dia)) or []:
            for h in c.get("RastreamentoHistorico") or []:
                pts.append((dt.datetime.fromisoformat(h["DataHoraCompleta"][:19]), h["Posicao"]["Latitude"], h["Posicao"]["Longitude"], h.get("Velocidade") or 0))
    return pts


# Na troca da senha do site, em 23/12/2026, o coletor não abriu o que estava publicado e as datas recomeçaram da consulta de
# endereços. A publicação das 20h10 (RUAS_DE) é a última de antes: na primeira vez, a base nasce dela. Até VOLTA_ATE.
RUAS_DE = "c341b25b624e75adbdd7c4999a3aecdb92e146a6"
VOLTA_ATE = "2026-12-26"


def historico_ruas(s, dia, gps_hoje):
    """Data da última coleta de cada rua da consulta de endereços: a mais nova entre a da própria consulta, a do último
    painel, a da base guardada e a de hoje pelo GPS. A base só é gravada depois de lida: o que não abre num dia (rede,
    troca da senha) não se perde. Devolve as datas, na ordem da lista de ruas, e a versão dessa lista."""
    c = json.load(open(arq_consulta()))
    n, cel = indice_ruas(c["streets"])
    nomes = ["%s|%s" % (r[0], r[1] or "") for r in c["streets"]]
    ult0 = c.get("ult0")
    ult0 = ult0 if isinstance(ult0, list) and len(ult0) == n else [0] * n
    repo = os.environ.get("GITHUB_REPOSITORY", "torrelimpagyn/trindade-coleta")
    painel = RAW_DADOS.format(repo=repo)
    ant, _ = ler_ruas(SAIDA, painel, nomes)
    base, leu = ler_ruas(arq_ruas(), "https://raw.githubusercontent.com/%s/dados/c/%s/ruas.enc.json" % (repo, CID["slug"]),
                         nomes, (0, 2, 5))   # um 404 só não prova que ela não existe (como em indice_hist)
    if leu and base is None and dia <= VOLTA_ATE:
        base, _ = ler_ruas("", painel.replace("/dados/", "/%s/" % RUAS_DE, 1), nomes)
        leu = base is not None
        if not leu:   # a coleta seguinte tenta de novo
            print("datas das ruas de antes da troca: falhou (%s)" % CID["nome"])
        else:
            if CID["slug"] == "luziania":   # em 02/12, às 04h14, a lista dela foi refeita e estas ruas trocaram de lugar: data de antes é de outra rua
                base = [0 if 208 <= i <= 1756 and v < 482670 else v for i, v in enumerate(base)]
            print("datas das ruas de volta (%s): %d ruas, 0 falhas" % (CID["nome"], sum(b > a for a, b in zip(ant or ult0, base))))
    ult = [max(x) for x in zip(ult0, ant or ult0, base or ult0)]
    if not ant and not base and CID.get("ruas"):   # primeira vez: busca os últimos 7 dias na INLOG
        for k in range(7, 0, -1):
            d = (dt.date.fromisoformat(dia) - dt.timedelta(days=k)).isoformat()
            try:
                marcar(ult, cel, gps_do_dia(s, d)); print("histórico das ruas: dia", d, "ok")
            except (SystemExit, Exception) as ex:   # a INLOG recusou esse dia: fica sem ele, o painel não para
                print("histórico das ruas: dia", d, "falhou:", ex)
    marcar(ult, cel, gps_hoje)
    if leu:
        criptografar(json.dumps(dict({"ruas": {x: v for x, v in zip(nomes, ult) if v}}, **({"hb": 1} if fuso_cidade() else {})), separators=(",", ":")).encode(), arq_ruas(), True)
    print("ruas com coleta registrada:", sum(1 for v in ult if v), "de", n)
    return ult, versao_ruas(nomes)


def seg(txt):
    """Duração da INLOG (TimeSpan do .NET): "hh:mm:ss", "d.hh:mm:ss" (mais de 24 h) ou com fração "hh:mm:ss.fffffff"."""
    if not txt:
        return 0
    try:
        h, m, s = str(txt).split(":")
        d, h = h.split(".") if "." in h else (0, h)
        return int(d) * 86400 + int(h) * 3600 + int(m) * 60 + int(float(s))
    except ValueError:
        return 0


# ---------------------------------------------------------------- ruas que ficaram sem coleta
_RUAS = {}


def ruas_faltando(amostra, raio=25, minimo=40):
    """Junta os trechos da rota programada sem coleta pelo GPS por nome de rua (ruas da consulta de endereços).
    Devolve {"nf": [[rua, bairro, metros sem coleta], ...], "nfm": metros sem coleta}."""
    if not amostra:
        return {}
    slug = CID.get("slug")
    if slug not in _RUAS:
        try:
            ruas = json.load(open(arq_consulta()))["streets"]
            _RUAS[slug] = (ruas,) + indice_ruas(ruas)[1:]
        except Exception:
            _RUAS[slug] = None
    falta = sum(m for _, _, m, ok in amostra if not ok)
    if not _RUAS[slug]:
        return {"nfm": round(falta)}
    ruas, cel = _RUAS[slug]
    sem = {}
    for la, lo, m, ok in amostra:
        if ok:
            continue
        c0, melhor, idx = (round(la / CELULA), round(lo / CELULA)), raio, None
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for pla, plo, i in cel.get((c0[0] + di, c0[1] + dj), ()):
                    d = dist_m((la, lo), (pla, plo))
                    if d <= melhor:
                        melhor, idx = d, i
        sem[idx] = sem.get(idx, 0) + m
    nf = [[ruas[i][0] if i is not None else "(trecho sem nome)", ruas[i][1] if i is not None else "", round(m)]
          for i, m in sem.items() if m >= minimo]
    nf.sort(key=lambda x: -x[2])
    return {"nf": nf, "nfm": round(falta)}   # todas as ruas (o relatório do fechamento lista todas)


# ---------------------------------------------------------------- garagem
def saida_setor(sai):
    """Saída e retorno à garagem do setor pelos rastreios dos controles: [(saída, retorno, 1º ponto, veículo), ...], um por
    caminhão. A saída é a do 1º caminhão a sair. Se um caminhão já rodava antes dela com o rastreio começando fora da
    garagem (ex.: Trindade 2004 em 07/12: AR-003 abriu o controle às 05:22 longe da garagem e o TD-05 só saiu às 11:03),
    a saída dele não está nesse rastreio: o setor fica sem saída aqui e o histórico completo do caminhão (garagem_hist)
    acha a saída verdadeira. Antes valia a saída do TD-05 (11:03), que depois era descartada por ser posterior à entrada
    no setor, e o card ficava sem saída. Devolve (saída, retorno, 1º ponto do GPS), em HH:MM."""
    com = sorted([x for x in sai if x[0]], key=lambda x: x[0])
    antes = [x for x in sai if not x[0] and x[2] and com and x[2] < com[0][0]]
    if com and not antes:
        vs = [x[1] for x in sai]   # retorno só quando todos os caminhões que rodaram no setor voltaram à garagem
        return com[0][0].strftime("%H:%M"), (max(vs).strftime("%H:%M") if vs and all(vs) else None), None
    if sai:
        return None, None, min(x[2] for x in sai if x[2]).strftime("%H:%M")   # GPS já começou fora da garagem
    return None, None, None


def garagem(trilha, gar):
    """Saída e retorno à garagem a partir do GPS do veículo (lista de (hora, (lat, lon)))."""
    trilha = sorted(trilha)
    if not trilha:
        return None, None, None
    dentro_g = [dist_m(p, gar) <= RAIO_GARAGEM for _, p in trilha]
    saida = volta = None
    if dentro_g[0]:   # só quando o rastreio começa na garagem: a primeira saída é a saída do turno
        for i in range(1, len(trilha)):
            if not dentro_g[i]:
                saida = trilha[i][0]; break
    # Rastreio que já começa fora da garagem: a saída foi antes dele (vem do histórico completo do caminhão). Uma ida
    # à garagem no meio do turno (almoço, troca de caminhão) não é a saída: antes ela virava "saída às 13:55" com
    # entrada no setor às 11:18.
    if dentro_g[-1] and not all(dentro_g):
        i = len(trilha) - 1
        while i > 0 and dentro_g[i - 1]:
            i -= 1
        if i > 0:
            volta = trilha[i][0]
    return saida, volta, trilha[0][0]


# ---------------------------------------------------------------- aterro
def dist_linha(p, linha):
    """Menor distância (m) entre o ponto e a polilinha."""
    melhor = 1e9
    for a, b in zip(linha, linha[1:]):
        bx, by = (b[1] - a[1]) * 111320 * C, (b[0] - a[0]) * 110574
        px, py = (p[1] - a[1]) * 111320 * C, (p[0] - a[0]) * 110574
        L2 = bx * bx + by * by
        t = max(0, min(1, (px * bx + py * by) / L2)) if L2 else 0
        melhor = min(melhor, math.hypot(px - t * bx, py - t * by))
    return melhor


def na_via(pos, ater=None):
    if CID.get("acesso") == "trindade":
        return any(dist_linha(pos, l) <= RAIO_ACESSO for l in ACESSO_ATERRO)
    return ater is not None and dist_m(pos, ater) <= RAIO_ACESSO_GERAL


def aterro(por_veic, ater):
    """Passagens pelo aterro: entrada, saída, duração e velocidade máxima dentro (pelo GPS de cada veículo)."""
    vis = []
    for v, pts in por_veic.items():
        atual = None
        for t in sorted(pts):
            pos, vel, cod = pts[t]
            if dist_m(pos, ater) <= RAIO_ATERRO:
                if atual and (t - atual["fim"]).total_seconds() <= SAIDA_ATERRO:   # saiu e voltou rápido: mesma passagem
                    atual["fim"] = t; atual["vmax"] = max(atual["vmax"], vel); atual["n"] += 1; atual["set"].add(cod)
                else:
                    if atual:
                        vis.append(atual)
                    atual = {"v": v, "ini": t, "fim": t, "vmax": vel, "n": 1, "set": {cod}}
            elif atual and (t - atual["fim"]).total_seconds() > SAIDA_ATERRO:
                vis.append(atual); atual = None
        if atual:
            vis.append(atual)
    out = []
    for a in sorted(vis, key=lambda x: x["ini"]):
        dur = int((a["fim"] - a["ini"]).total_seconds())
        if a["n"] < 2 and dur < 60:
            continue
        pts = por_veic[a["v"]]
        ida = [pts[t][1] for t in pts if a["ini"] - dt.timedelta(seconds=JANELA_ACESSO) <= t < a["ini"]
               and dist_m(pts[t][0], ater) > RAIO_ATERRO and na_via(pts[t][0], ater)]
        volta = [pts[t][1] for t in pts if a["fim"] < t <= a["fim"] + dt.timedelta(seconds=JANELA_ACESSO)
                 and dist_m(pts[t][0], ater) > RAIO_ATERRO and na_via(pts[t][0], ater)]
        out.append({"v": a["v"], "s": sorted(a["set"]), "ini": a["ini"].strftime("%Y-%m-%d %H:%M"), "fim": a["fim"].strftime("%Y-%m-%d %H:%M"),
                    "dur": dur, "vmax": round(a["vmax"]), "vida": round(max(ida)) if ida else None, "vvolta": round(max(volta)) if volta else None})
        print("    aterro", a["v"], out[-1]["ini"], "→", out[-1]["fim"][11:], dur // 60, "min · vmax", out[-1]["vmax"], "km/h",
              "· via de acesso: chegada", out[-1]["vida"], "(%d pts)" % len(ida), "saída", out[-1]["vvolta"], "(%d pts)" % len(volta))
    return out


# ---------------------------------------------------------------- depois que a INLOG fecha o setor
def episodios(pts, zona):
    """Agrupa os pontos (hora, pos, vel) em trechos seguidos na mesma zona (aterro, garagem, setor, apoio:XXXX)."""
    eps, atual = [], None
    for t, pos, vel in pts:
        z = zona(pos, vel)
        if z is None:
            if atual and (t - atual["fim"]).total_seconds() > 300:   # mais de 5 min fora: fecha o trecho
                eps.append(atual); atual = None
            continue
        if atual and atual["z"] == z and (t - atual["fim"]).total_seconds() <= 600:
            atual["fim"] = t
        else:
            if atual:
                eps.append(atual)
            atual = {"z": z, "ini": t, "fim": t}
    if atual:
        eps.append(atual)
    MIN = {"aterro": 120, "garagem": 600, "setor": 300}
    return [e for e in eps if (e["fim"] - e["ini"]).total_seconds() >= MIN.get(e["z"], 600) or e is eps[-1] and e["z"] in ("aterro", "garagem")]


def apos_fechar(s, o, fin, setores, gar, ater, hoje):
    """Classifica o que o veículo fez depois que a INLOG fechou o setor incompleto:
    apoio (outra rota), aterro, indo ao aterro, voltou/continuou no setor ou garagem (encerrou de fato)."""
    t_fin = dt.datetime.fromisoformat(fin[0])
    fim = t_fin + dt.timedelta(hours=6)
    if hoje:
        fim = min(fim, dt.datetime.now(TZ).replace(tzinfo=None))
    gmt = lambda t: t.replace(tzinfo=TZ).astimezone(dt.timezone.utc).strftime("%Y-%m-%d%%20%H:%M:%S")
    pts = sorted((dt.datetime.fromisoformat(p["DataHora"][:19]), (p["Latitude"] / 1e6, p["Longitude"] / 1e6), p.get("Velocidade") or 0)
                 for p in pegar_json(s, HISTV.format(v=fin[1], a=gmt(t_fin), b=gmt(fim))) or [] if p.get("Latitude") and p.get("DataHora"))
    pts = [p for p in pts if p[0] >= t_fin]
    out = {"t": None, "f": t_fin.strftime("%H:%M"), "v": fin[2]}
    if not pts:
        return out
    out["u"] = pts[-1][0].strftime("%H:%M")

    def zona(pos, vel):
        if ater and dist_m(pos, ater) <= RAIO_ATERRO:
            return "aterro"
        if gar and dist_m(pos, gar) <= RAIO_GARAGEM:
            return "garagem"
        if vel > VEL_MAX:
            return None
        if o["ring"] and any(dentro(pos, r) for r in o["ring"]):
            return "setor"
        for x in setores:
            if x is not o and x["s"] != o["s"] and x.get("ring") and any(dentro(pos, r) for r in x["ring"]):
                return "apoio:" + x["s"]
        return None

    eps = episodios(pts, zona)
    g = next((i for i, e in enumerate(eps) if e["z"] == "garagem" and (e["fim"] - e["ini"]).total_seconds() >= 600), None)
    if g is not None:   # voltou à garagem: o turno acabou ali (o que vem depois é outro turno)
        eps = eps[:g + 1]
    por_cod = {x["s"]: x for x in setores}
    # apoio: o veículo tem controle na outra rota (INLOG) ou ficou 20 min ou mais coletando nela (GPS)
    apoio = next((e for e in eps if e["z"].startswith("apoio:") and (fin[2] in (por_cod.get(e["z"][6:]) or {}).get("veic", [])
                                                                        or (e["fim"] - e["ini"]).total_seconds() >= 1200)), None)
    if apoio:
        out.update(t="apoio", r=apoio["z"][6:], h=apoio["ini"].strftime("%H:%M"))
        return out
    teve_aterro = next((e for e in eps if e["z"] == "aterro"), None)
    ult = eps[-1] if eps else None
    # indo ao aterro: depois do último trecho, o GPS vem se aproximando do aterro
    depois = [p for p in pts if not ult or p[0] > ult["fim"]]
    if hoje and ater and len(depois) >= 3 and not (ult and ult["z"] == "garagem"):
        d0, d1 = dist_m(depois[0][1], ater), dist_m(depois[-1][1], ater)
        if d1 < d0 - 800 and d1 < 15000:
            out.update(t="indo", h=depois[0][0].strftime("%H:%M"), km=round(d1 / 1000, 1))
            return out
    if not ult:
        return out
    if ult["z"] == "aterro":
        out.update(t="aterro", h=ult["ini"].strftime("%H:%M"), agora=bool(hoje and zona(pts[-1][1], pts[-1][2]) == "aterro"))
    elif ult["z"] == "setor":
        out.update(t="setor" if teve_aterro else "coleta", h=ult["ini"].strftime("%H:%M"))
    elif ult["z"].startswith("apoio:") and teve_aterro:   # só passou por outra rota (sem caracterizar apoio)
        out.update(t="aterro", h=teve_aterro["ini"].strftime("%H:%M"), agora=False)
    elif ult["z"] == "garagem":
        out.update(t="garagem", h=ult["ini"].strftime("%H:%M"))
        if teve_aterro:
            out["a"] = teve_aterro["ini"].strftime("%H:%M")
    return out


def periodos_garagem(pts, gar):
    """Períodos (entrou, saiu) em que o GPS do caminhão ficou dentro do raio da garagem; saiu = None se ainda está lá."""
    per, ini = [], None
    for t, pos in pts:
        if dist_m(pos, gar) <= RAIO_GARAGEM:
            if ini is None:
                ini = t
        elif ini is not None:
            per.append((ini, t))
            ini = None
    if ini is not None:
        per.append((ini, None))
    return [(x, y) for x, y in per if y is None or (y - x).total_seconds() >= 300]   # só passou perto (menos de 5 min) não conta


def garagem_hist(s, setores, gar, dia, at):
    """Completa a saída e o retorno à garagem com o histórico completo do GPS do caminhão. O rastreio que a INLOG
    manda junto com o controle só cobre o tempo do controle: pode começar depois da saída ou acabar antes da volta."""
    if not gar:
        return
    hoje = at != "final"
    agora = dt.datetime.now(TZ).replace(tzinfo=None)
    pede_v = lambda o: not o.get("volta") and (not hoje or o["sit"] != "ATIVO")
    falta = [o for o in setores if o.get("_cv") and o.get("_tr") and (not o.get("saida") or pede_v(o))]
    ini_v = {}   # primeiro ponto do caminhão nos setores do dia (a saída da garagem vem antes disso)
    for o in setores:
        for v, cv in (o.get("_cv") or {}).items():
            if v in (o.get("_tr") or {}):
                ini_v[cv] = min(ini_v.get(cv, o["_tr"][v][0]), o["_tr"][v][0])
    jan = {}   # código do veículo -> [início, fim] da busca
    for o in falta:
        for v, cv in o["_cv"].items():
            if v not in o["_tr"]:
                continue
            t0, t1 = o["_tr"][v]
            a = ini_v[cv] - dt.timedelta(hours=5) if not o.get("saida") else t1 - dt.timedelta(minutes=15)
            b = t1 + dt.timedelta(hours=6) if pede_v(o) else t0 + dt.timedelta(minutes=15)
            if hoje:
                b = min(b, agora)
            j = jan.setdefault(cv, [a, b])
            j[0], j[1] = min(j[0], a), max(j[1], b)
    gmt = lambda t: t.replace(tzinfo=TZ).astimezone(dt.timezone.utc).strftime("%Y-%m-%d%%20%H:%M:%S")
    per, buscar = {}, []
    for cv, (a, b) in jan.items():
        k = "%s|%s|gar|%s" % (CID["slug"] + marca_fuso(), dia, cv)
        g = GPSX.get(k)
        if hoje and g and time.time() - g["t"] < 900 and g["a"] <= a.isoformat() and g["b"] >= b.isoformat()[:13]:
            per[cv] = [(dt.datetime.fromisoformat(x), dt.datetime.fromisoformat(y) if y else None) for x, y in g["per"]]
        elif b > a:
            buscar.append((cv, k, a, b, HISTV.format(v=cv, a=gmt(a), b=gmt(b))))
    buscar_varios(s, [x[4] for x in buscar], n=6)
    for cv, k, a, b, u in buscar:
        try:
            pts = sorted((dt.datetime.fromisoformat(p["DataHora"][:19]), (p["Latitude"] / 1e6, p["Longitude"] / 1e6))
                         for p in pegar_json(s, u) or [] if p.get("Latitude") and p.get("DataHora"))
        except (SystemExit, Exception) as e:
            print("  histórico do veículo", cv, "indisponível:", e)
            continue
        per[cv] = periodos_garagem(pts, gar)
        if hoje:
            GPSX[k] = {"t": time.time(), "a": a.isoformat(), "b": b.isoformat()[:13],
                       "per": [[x.isoformat(), y.isoformat() if y else None] for x, y in per[cv]]}
    for o in falta:
        sai, vol = [], []
        for v, cv in o["_cv"].items():
            if cv not in per or v not in o["_tr"]:
                continue
            t0, t1 = o["_tr"][v]
            ds = [y for x, y in per[cv] if y and y <= t0 + dt.timedelta(minutes=10)]   # última saída antes de começar
            if ds:
                sai.append(max(ds))
            vs = [x for x, y in per[cv] if x >= t1 - dt.timedelta(minutes=10) and (y is None or (y - x).total_seconds() >= 600)]
            if vs:
                vol.append(min(vs))   # primeira chegada (de pelo menos 10 min) depois do fim do rastreio no setor
            g = o.setdefault("_gv", {}).setdefault(v, [None, None])
            g[0], g[1] = g[0] or (max(ds) if ds else None), g[1] or (min(vs) if vs else None)
        if not o.get("saida") and sai:
            o["saida"] = min(sai).strftime("%H:%M")
            o.pop("rast0", None)
        if pede_v(o) and vol:
            o["volta"] = max(vol).strftime("%H:%M")
        if sai or vol:
            print("   ", o["s"], "garagem pelo GPS do caminhão: saída", o.get("saida"), "· retorno", o.get("volta"))


def inicio_controle(c):
    """Quando o controle da INLOG começou: o primeiro ponto do rastreio ou o início da coleta no setor."""
    col = c.get("SetoresColeta") or []
    ts = [h.get("DataHoraCompleta") for h in c.get("RastreamentoHistorico") or [] if h.get("DataHoraCompleta")]
    ts += [t for t in ((col[0].get("DataHoraInicio") if col else None), c.get("DataHoraInicio")) if t]
    try:
        return min(dt.datetime.fromisoformat(t[:19]) for t in ts) if ts else None
    except (ValueError, TypeError):
        return None


DUPLA_DESDE = "2026-06-01"   # a checagem vale para todo o histórico do site, que começa em 16/06/2026 (Torre de Controle, 31/12/2026)
DUPLA_FOLGA = 5              # pontos: erro aceito do rastreio (falha de sinal, rua larga) ao confirmar o número da INLOG


def conferir_inlog(o, dia):
    """Checagem dupla: o percentual da INLOG só vale se o rastreio do caminhão confirma, e confirmado é ele que aparece, igual ao
    da tela da INLOG. O percentual que vale fica em vp (o painel, a consulta e o relatório mostram esse número):
    - até DUPLA_FOLGA pontos de diferença, ou a INLOG na meta e o rastreio com a folga: o número da INLOG;
    - rastreio na meta: o rastreio, mesmo com a INLOG até DUPLA_FOLGA pontos atrás (senão a rota finalizada voltaria a incompleta
      quando a INLOG registrasse mais ruas);
    - rastreio abaixo disso: o rastreio, e o setor leva a marca nc (a INLOG não se confirma);
    - rastreio acima disso: o rastreio (o caminhão passou e a INLOG não registrou).
    Setor com rota por dia da semana: compara com a INLOG só na rota do dia (pr), porque a grade dela soma as de todos os dias.
    Sem rastreio para comparar (rota sem percurso cadastrado, caminhão sem GPS), vale a INLOG.
    Coleta de hoje lançada na agenda de ontem (agd): o percentual da INLOG traz a coleta de ontem junto, então vale só o
    rastreio, sem folga. Trindade 2000, 30/12/2026: o controle de 29/12 ficou aberto, a INLOG seguia nos 100% de ontem e
    a rota de hoje, na metade, ia aparecer como finalizada."""
    o.pop("nc", None); o.pop("vp", None)
    if dia < DUPLA_DESDE:
        return
    pct, gps = (o["pr"] if o.get("pr") is not None else o.get("pct")) or 0, o.get("pgps")
    meta = lambda p: int(p + 0.5) >= 95   # inteiro, como aparece
    if gps is None:
        o["vp"] = pct
    elif (o.get("agd") and not o.get("ag1")) or o.get("seg") or not pct:
        o["vp"] = gps
        if gps < pct:
            o["nc"] = 1
    elif gps >= 95 - DUPLA_FOLGA if meta(pct) else abs(pct - gps) <= DUPLA_FOLGA and not meta(gps):
        o["vp"] = pct
    else:
        o["vp"] = gps
        if gps < pct:
            o["nc"] = 1


def acertar_previsao(o):
    """A previsão sai do rastreio; quando o número que aparece é o da INLOG, ela passa a ser a hora de ele chegar a 95%."""
    if o.get("ritmo") is None or o.get("vp") is None or o.get("pgps") is None:
        return
    if int(o["vp"] + 0.5) >= 95:
        o.pop("ritmo"); o.pop("eta", None)
    elif o.get("eta") and o["vp"] != o["pgps"]:
        m = int(o["eta"][:2]) * 60 + int(o["eta"][3:5]) + round((o["pgps"] - o["vp"]) / o["ritmo"] * 60)
        o["eta"] = "%02d:%02d" % (m // 60 % 24, m % 60)


def pct_gps(o):
    """Percentual que vale no painel e no relatório (vp, ver conferir_inlog). Dia fechado antes da checagem dupla: o maior entre o
    rastreio (rota programada × GPS) e a INLOG."""
    if o.get("vp") is not None:
        return o["vp"]
    return max(o["pgps"] if o.get("pgps") is not None else 0, 0 if o.get("nc") else o.get("pct") or 0)


def encerrou(o, fim=False):
    """Setor incompleto: saiu e terminou abaixo de 95% (no dia em andamento, só os que a INLOG já fechou e, sem macro aberta, os que
    o rastreio não vê coletando há mais de 30 min, como nas telas)."""
    if o["sit"] == "GPS" and not fim and o.get("fim_gps"):
        agora = dt.datetime.now(TZ)
        if (agora.hour * 60 + agora.minute - int(o["fim_gps"][:2]) * 60 - int(o["fim_gps"][3:5])) % 1440 <= 30:
            return False
    return (o["sit"] != "AGUARDANDO" or bool(o["pct"])) and int(pct_gps(o) + 0.5) < 95 and (fim or o["sit"] != "ATIVO")   # inteiro, como aparece: 94,6% conta como 95%


def estado_gps(o, trilhas, gar, ater):
    """Onde o rastreio deixou o caminhão em relação ao setor (base do status no painel):
    uset = última hora com GPS dentro do setor (polígono ou a até 100 m da borda), ugps = hora do último ponto,
    zf = zona do último ponto (setor, garagem, aterro ou fora) e atp = foi ao aterro depois de sair do setor."""
    pts = sorted(p for tr in trilhas.values() for p in tr)
    if not pts:
        return {}
    out = {"ugps": pts[-1][0].strftime("%H:%M")}
    aneis = [list(r) + [r[0]] for r in o.get("ring") or [] if len(r) > 2]
    if not aneis:
        return out
    la = [q[0] for r in aneis for q in r]
    lo = [q[1] for r in aneis for q in r]
    caixa = (min(la) - .0015, max(la) + .0015, min(lo) - .0015, max(lo) + .0015)

    def no_setor(p):
        if not (caixa[0] <= p[0] <= caixa[1] and caixa[2] <= p[1] <= caixa[3]) or (gar and dist_m(p, gar) <= RAIO_GARAGEM):
            return False   # fora da área do setor, ou parado na garagem (que fica colada no setor 3005)
        return any(dentro(p, r) for r in aneis) or any(dist_linha(p, r) <= 100 for r in aneis)
    i = len(pts) - 1
    while i >= 0 and not no_setor(pts[i][1]):
        i -= 1
    fim = pts[-1][1]
    if gar and dist_m(fim, gar) <= RAIO_GARAGEM:
        out["zf"] = "garagem"
    elif ater and dist_m(fim, ater) <= RAIO_ATERRO:
        out["zf"] = "aterro"
    else:
        out["zf"] = "setor" if i == len(pts) - 1 else "fora"
    if i >= 0:
        out["uset"] = pts[i][0].strftime("%H:%M")
        out["atp"] = bool(ater and any(dist_m(p[1], ater) <= RAIO_ATERRO + 200 for p in pts[i + 1:]))
    return out


# ---------------------------------------------------------------- principal
def montar(s, dia, cad, at):
    """Monta o quadro de um dia (hoje ou um dia anterior)."""
    gar = tuple(cad["garagem"]) if cad.get("garagem") else None
    ater0 = tuple(cad["aterro"]) if cad.get("aterro") else None
    grid = pegar_json(s, GRID.format(d=dia))
    vizinho = lambda k: pegar_json(s, GRID.format(d=(dt.date.fromisoformat(dia) + dt.timedelta(days=k)).isoformat()))["Data"]["Data"] or []
    try:
        g_ontem = vizinho(-1)   # sem resposta: ao vivo fica a última coleta boa, e o fechamento tenta de novo (a coleta que a véspera guardou sumiria dos dois dias)
    except SystemExit:
        if at == "final" and dia >= DUPLA_DESDE:
            raise
        g_ontem = []
    # no fechamento: setores cuja coleta aberta a partir das 22h é da manhã seguinte (adiante) e os que só tinham essa (passou)
    g_amanha, adiante, passou = None, set(), []
    if at == "final" and dia >= DUPLA_DESDE:
        try:
            g_amanha = vizinho(1)
            adiante = passam_adiante(grid["Data"]["Data"], g_amanha)
        except (SystemExit, Exception):
            pass
    herda = passam_adiante(g_ontem, grid["Data"]["Data"]) if dia >= DUPLA_DESDE else set()   # e os que este dia recebe da véspera
    linhas = [grade_em_brasilia(x) for x in grid["Data"]["Data"] if da_cidade(x.get("MacroSetor"), x.get("Setor"))]
    lin_col = linhas_da_coleta(dia, g_ontem, grid["Data"]["Data"], g_amanha) if dia >= DUPLA_DESDE else linhas
    frota = {idv(x.get(k)) for x in linhas for k in ("Veiculo", "Placa") if x.get(k)}   # caminhões da cidade (só eles entram pelo GPS)
    # A INLOG repete o mesmo setor em várias linhas (uma por viagem/veículo, ou uma "ATIVO" e outra "AGUARDANDO").
    # Fica uma linha por setor: a que tem coleta ativa; senão a executada; senão a aguardando.
    # "FORA AGENDA": macro aberta num setor que não era do dia; se começou hoje, vale mais que a linha aguardando.
    prio = {"ATIVO": 0, "EXECUTADO": 1, "AGUARDANDO": 2}
    amanha = (dt.date.fromisoformat(dia) + dt.timedelta(days=1)).strftime("%d/%m")
    de_hoje = lambda a: a.startswith(dia[8:10] + "/" + dia[5:7]) or (dia >= DUPLA_DESDE and a.startswith(amanha) and a[6:11] < "04:00")   # o turno da noite passa da meia-noite
    comecou_hoje = lambda x: dia >= DUPLA_DESDE and de_hoje((x.get("DisplayDataInicioAtividade") or "").strip())
    try:
        apt = apontamentos(s, lin_col, at == "final", estrito=at == "final")   # FIM SETOR e CHEG GARAGEM de cada setor (macros do motorista)
    except Exception as e:
        print("  apontamentos falharam:", type(e).__name__)
        apt = None
    pesos = pesos_grade(lin_col)   # pesagem da balança lançada na INLOG, somando os caminhões do setor
    try:
        pviag = pesagens(s, lin_col) or {}   # e o peso de cada viagem (uma pesagem por descarga no aterro)
    except Exception as e:
        print("  pesagem por viagem falhou:", type(e).__name__)
        pviag = {}
    melhor, veics, turno_prog = {}, {}, {}
    for x in linhas:
        cod = codigo(x.get("Setor"))
        if norm(x.get("Turno") or ""):
            turno_prog.setdefault(cod, x["Turno"])   # o turno vem na linha da programação, que nem sempre é a escolhida abaixo
        if x.get("Veiculo"):
            veics.setdefault(cod, [])
            if x["Veiculo"] not in veics[cod]:
                veics[cod].append(x["Veiculo"])
        sit_x = (x.get("Situacao") or "").strip()
        chave = (1 if sit_x == FORA_AGENDA and comecou_hoje(x) else prio.get(sit_x, 3), 0 if x.get("Controle") else 1, -(x.get("PorcentagemRound") or 0), -len(x.get("Setor") or ""))
        if cod not in melhor or chave < melhor[cod][0]:
            melhor[cod] = (chave, x)
    linhas = [v[1] for v in melhor.values()]
    # a linha escolhida (com controle ou coleta) pode vir sem turno enquanto outra linha do mesmo setor traz o da programação
    linhas = [dict(x, Turno=turno_prog[codigo(x.get("Setor"))]) if not norm(x.get("Turno") or "") and turno_prog.get(codigo(x.get("Setor"))) else x
              for x in linhas]
    # A INLOG às vezes "pendura" a coleta de hoje num registro aberto do dia anterior
    # (ex.: setor iniciado às 04h30 e contado na agenda de ontem). Nesses casos uso o registro de ontem.
    ontem = (dt.date.fromisoformat(dia) - dt.timedelta(days=1)).isoformat()
    ddmm = dia[8:10] + "/" + dia[5:7]
    # Trindade não tem turno da noite (em Valparaíso ele se chama INTEGRAL): lá o caminhão que está na rua às 04h já faz a manhã de hoje (em 31/12/2026 ela saiu à 01h)
    tem_noite = tem_noturno(grid["Data"]["Data"] + g_ontem)
    madruga = dia >= DUPLA_DESDE and not tem_noite   # a macro da manhã, aberta de madrugada, vai para a agenda de ontem
    emprestado = {}
    for y in g_ontem:
        if da_cidade(y.get("MacroSetor")):
            frota.update(idv(y.get(k)) for k in ("Veiculo", "Placa") if y.get(k))
        y = grade_em_brasilia(y) if da_cidade(y.get("MacroSetor"), y.get("Setor")) else {}
        a = (y.get("DisplayDataInicioAtividade") or "").strip()
        if a.startswith(ddmm) or (codigo(y.get("Setor")) in herda and a.startswith(ontem[8:10] + "/" + ontem[5:7]) and a[6:11] >= "22:00"):
            emprestado[codigo(y.get("Setor"))] = y
    cams = caminhoes_grade([grid["Data"]["Data"], g_ontem])   # quem está sem macro aberta também é caminhão da cidade
    if dia >= DUPLA_DESDE:
        frota.update(idv(v) for v in cams)
    servico = {}   # caminhão que abriu a macro de serviços especiais hoje: a partir de quando
    for x in grid["Data"]["Data"]:
        if x.get("Veiculo") and x.get("Controle") and servicos(x.get("MacroSetor")):
            a, d0 = (grade_em_brasilia(x).get("DisplayDataInicioAtividade") or "").strip(), dt.datetime.fromisoformat(dia)
            try:
                h0 = d0 + dt.timedelta(days=a.startswith(amanha), hours=int(a[6:8]), minutes=int(a[9:11])) if de_hoje(a) else d0
            except ValueError:
                h0 = d0
            servico[x["Veiculo"]] = min(h0, servico.get(x["Veiculo"], h0))
    try:
        frota |= frota_recente(s, dia)   # + caminhões que estiveram na grade da cidade nas últimas 2 semanas (reserva e apoio)
    except Exception as e:
        print("  frota recente falhou:", e)
    setores, gps_dia, por_veic, pend = [], [], {}, []
    jan_ini = dt.datetime.fromisoformat(dia) + dt.timedelta(hours=2)   # o dia operacional vai das 02h às 04h do dia seguinte
    jan_fim = jan_ini + dt.timedelta(hours=26)
    aneis = aneis_cidade(s, linhas, dia)
    urls = []
    for x in linhas:   # baixa tudo de uma vez, em paralelo
        y = emprestado.get(codigo(x.get("Setor"))) if (x.get("Situacao") or "").strip() == "AGUARDANDO" and not x.get("PorcentagemRound") else None
        z, dz = (y, ontem) if y else (x, dia)
        if z.get("CodigoSetor"):
            urls.append(PLANO.format(c=z["CodigoSetor"], d=dz))
            if z.get("Controle"):
                urls += [ROTA.format(c=z["CodigoSetor"], d=dz), DETALHE.format(c=z["CodigoSetor"], d=dz)]
        y2 = emprestado.get(codigo(x.get("Setor"))) if not y else None
        if y2 and y2.get("Controle") and y2.get("CodigoSetor"):
            urls.append(ROTA.format(c=y2["CodigoSetor"], d=ontem))
    buscar_varios(s, urls)
    realizados = {}   # CodigoSetor → setores realizados do dia (para os apontamentos de quem já voltou à garagem)
    for x in linhas:
        j = _RESP.get(DETALHE.format(c=x.get("CodigoSetor"), d=dia)) if x.get("CodigoSetor") else None
        if isinstance(j, dict):
            realizados[str(x["CodigoSetor"])] = [r["Codigo"] for r in j.get("SetoresRealizado") or [] if isinstance(r, dict) and r.get("Codigo")]
    rot_turno = rotulos_turno(linhas)
    for x in linhas:
        cod = codigo(x.get("Setor"))
        dia_x, extra, pdia = dia, None, x.get("PorcentagemRound") or 0
        if (x.get("Situacao") or "").strip() == "AGUARDANDO" and not x.get("PorcentagemRound") and cod in emprestado:
            x = dict(emprestado[cod], Turno=x.get("Turno")); dia_x = ontem
        elif cod in emprestado:
            extra = emprestado[cod]   # hoje o setor tem registro e também uma coleta de hoje lançada na agenda de ontem: junta os dois
        info = cad["setores"].get(cod, {}) if cad.get("setores") else {}
        o = {"s": cod, "turno": TURNO_FIXO.get(CID.get("slug"), {}).get(cod) or turno_cidade(turno_do_setor(x, rot_turno)), "sit": (x.get("Situacao") or "").strip(), "pct": x.get("PorcentagemRound") or 0,
             "ult": x.get("DisplayUltimoPeriodico"), "pos": [x["Latitude"] / 1e6, x["Longitude"] / 1e6] if x.get("Latitude") else None,
             "veic": list(veics.get(cod) or ([x["Veiculo"]] if x.get("Veiculo") else [])), "entrada": None, "dist": 0, "vel": None, "stop": 0, "par": [], "lin": [],
             "ring": [[[round(a, 5), round(b, 5)] for a, b in dec(r)] for r in info.get("aneis", [])] if info else [r for r in aneis.get(str(x.get("CodigoSetor")), []) if len(r) > 2]}
        o.update((apt or {}).get(cod) or {})   # fs: fim do setor; cg: chegada à garagem (apontamentos)
        if cod in pesos:
            o["peso"], o["pv"] = pesos[cod]["kg"], pesos[cod]["pv"]
            if pviag.get(cod):   # (pdia é outra coisa aqui: o percentual do registro do dia)
                o["pd"] = pviag[cod]   # [[hora, kg, caminhão], ...]
        dn = dias_no_nome(x)
        if not norm(x.get("Turno") or "") and turno_no_nome(x) and not (dn and dt.date.fromisoformat(dia).weekday() in dn):
            o["fp"] = 1   # nenhuma linha da grade traz turno e o nome não diz que o setor roda neste dia da semana: fora da programação (repasse ou controle aberto no setor errado)
        pontos, trilhas, km_pt, trv = [], {}, {}, {}
        n_ok = n_velho = n_ontem = n_seg = 0
        aberto = False   # algum controle do dia ainda sem fim na INLOG
        cpt, paradas = [], []   # acionamentos do compactador (sensor) e paradas longas no setor
        sens = [0, 0, 0]   # pontos com compactador, com porta aberta, com os dois
        fontes = [(f, d) for f, d in ((x, dia_x), (extra, ontem)) if f and f.get("Controle") and f.get("CodigoSetor")]
        for fx, fd in fontes:
            for c in pegar_lista(s, ROTA.format(c=fx["CodigoSetor"], d=fd)):
                ic = inicio_controle(c)
                cedo_x = cod in herda and fd != dia and ic is not None and jan_ini - dt.timedelta(hours=4) <= ic < jan_ini + dt.timedelta(hours=2)
                if ic and not (jan_ini <= ic < jan_fim) and not cedo_x:
                    n_velho += 1   # controle de outro dia (a INLOG às vezes devolve o de ontem): não entra nos dados de hoje
                    continue
                if cod in adiante and fd == dia and ic and ic >= MANHA_SEGUINTE(dia):
                    n_velho += 1; n_seg += 1   # manhã seguinte, aberta de madrugada: conta no dia dela (ao vivo o caminhão continua aparecendo)
                    continue
                vc = (c.get("Veiculo") or {}).get("Identificador")
                if fd != dia:   # controle na agenda de ontem: só entra se começou no horário do turno do setor e o caminhão coletou nele
                    h0 = INICIO_TURNO.get(o["turno"] or "")
                    if ic and h0 is not None and not cedo_x and ic < jan_ini.replace(hour=0) + dt.timedelta(hours=h0 - 5):
                        print("   ", cod, "controle de", vc, "das", ic.strftime("%H:%M"), "na agenda de ontem fora do turno", o["turno"], "→ não entra")
                        n_velho += 1
                        continue
                    if not coletou_no_setor(c, o["ring"], gar=gar):
                        print("   ", cod, "controle de", vc, "na agenda de ontem sem coleta no setor pelo GPS → não entra")
                        n_velho += 1
                        continue
                elif c.get("DataHoraFinalizacao") and not coletou_no_setor(c, o["ring"], gar=gar):
                    print("   ", cod, "controle de", vc, "fechado sem coleta no setor pelo GPS (setor errado na INLOG?) → não entra")
                    n_velho += 1
                    continue
                n_ok += 1
                aberto = aberto or not c.get("DataHoraFinalizacao")
                if fd != dia:
                    n_ontem += 1
                v = (c.get("Veiculo") or {}).get("Identificador")
                if v and c.get("CodigoVeiculo"):
                    o.setdefault("_cv", {})[v] = c["CodigoVeiculo"]   # para buscar o GPS completo do caminhão
                if v and v not in o["veic"]:
                    o["veic"].append(v)
                col = c.get("SetoresColeta") or []
                ent = col[0].get("DataHoraInicio") if col else None
                if c.get("DataHoraFinalizacao") and c.get("CodigoVeiculo"):   # quando a INLOG fechou o controle
                    o.setdefault("_fins", []).append((c["DataHoraFinalizacao"][:19], c["CodigoVeiculo"], v))
                if ent and (o.get("_ent") is None or ent < o["_ent"]):
                    o["_ent"], o["entrada"] = ent, ent[11:16]
                H = c.get("RastreamentoHistorico") or []
                for h in H:   # sensor do compactador (INLOG: InfoWindow.AcionamentoCompactador)
                    ac, pa = (h.get("InfoWindow") or {}).get("AcionamentoCompactador") is True, h.get("AbriuPorta") == "T"
                    sens[0] += ac; sens[1] += pa; sens[2] += ac and pa
                    if ac:
                        cpt.append((dt.datetime.fromisoformat(h["DataHoraCompleta"][:19]), (h["Posicao"]["Latitude"], h["Posicao"]["Longitude"]), seg(h.get("TempoParado")), v or "?"))
                tr = trilhas.setdefault(v or "?", [])
                for h in H:
                    t = dt.datetime.fromisoformat(h["DataHoraCompleta"][:19])
                    km_pt[(v or "?", t)] = (h.get("Distancia") or 0) / 1000   # mesmo ponto em dois controles conta uma vez só
                    pos = (h["Posicao"]["Latitude"], h["Posicao"]["Longitude"])
                    pontos.append(pos)
                    tr.append((t, pos))
                    trv.setdefault(v or "?", []).append((t, pos, h.get("Velocidade") or 0))
                    gps_dia.append((t, pos[0], pos[1], h.get("Velocidade") or 0))
                    por_veic.setdefault(v or "?", {})[t] = (pos, h.get("Velocidade") or 0, cod)
                for p in c.get("PontosParada") or []:   # só paradas longas (>= 5 min) dentro do setor
                    d = seg(p.get("TempoParado"))
                    if d < PARADA_MIN or not p.get("Latitude"):
                        continue
                    pt = (p["Latitude"] / 1e6, p["Longitude"] / 1e6)
                    if o["ring"] and not any(dentro(pt, r) for r in o["ring"]):
                        continue
                    paradas.append((v or "?", p.get("DataHoraInicio") or "", p.get("DataHoraFim") or "", d, round(pt[0], 5), round(pt[1], 5)))
        paradas = paradas_unicas(paradas)
        o["par"] = [[i[11:16], f[11:16], d, la, lo] for _, i, f, d, la, lo in paradas]
        o["stop"] = sum(p[3] for p in paradas)
        so_velho = bool(n_velho and not n_ok)
        if n_seg and so_velho:
            passou.append(cod)
        if n_seg and so_velho and o.get("fp"):
            continue
        if n_seg and n_ok:   # o percentual da INLOG no dia soma a coleta da manhã seguinte
            o["seg"] = 1
            if n_ok == n_ontem:
                o["pct"] = 0
        if o["sit"] == FORA_AGENDA and dia >= DUPLA_DESDE:   # o painel só conhece aguardando, ativo e executado
            o["sit"] = "ATIVO" if aberto else "EXECUTADO"
        ativ = (x.get("DisplayDataInicioAtividade") or "").strip()
        if dia_x == dia and not n_ok and ((ativ and not de_hoje(ativ)) or (not ativ and o["sit"] == "EXECUTADO" and not n_velho)):
            # registro de outro dia que a INLOG ainda mostra na grade de hoje (de madrugada, antes de gerar a agenda do dia): não é rota de hoje
            print("   ", cod, "registro de outro dia na grade de hoje (início", ativ or "—", "·", o["sit"], o["pct"], "%) → fora do painel de hoje")
            continue
        if cpt:   # junta acionamentos seguidos (até 3 min e 40 m) num ciclo de compactação
            cpt.sort(key=lambda x: (x[3], x[0]))
            ciclos = []
            for t_, p_, d_, v_ in cpt:
                c_ = ciclos[-1] if ciclos else None
                if c_ and c_[4] == v_ and (t_ - c_[5]).total_seconds() <= 180 and dist_m(p_, c_[6]) <= 40:
                    c_[3] += d_; c_[5] = t_
                else:
                    ciclos.append([p_[0], p_[1], t_.strftime("%H:%M"), d_, v_, t_, p_])
            o["cpt"] = [[round(c_[0], 5), round(c_[1], 5), c_[2], c_[3], c_[4]] for c_ in sorted(ciclos, key=lambda c_: c_[5])]
            if CID.get("slug") == "trindade" and at != "final":
                print("   ", cod, "sensor INLOG: %d pontos com compactador, %d com porta aberta (%d com os dois) ·" % tuple(sens), len(o["cpt"]), "ciclos:",
                      ", ".join("%s %s %ds" % (c_[4], c_[2], c_[3]) for c_ in o["cpt"]))
        if n_ontem:   # coleta de hoje que a INLOG lançou na agenda de ontem (a tela de hoje da INLOG não mostra essa coleta)
            o["agd"], o["pdia"] = ontem, pdia
            if dn and dt.date.fromisoformat(ontem).weekday() not in dn and not extra and dia >= DUPLA_DESDE:
                o["ag1"] = 1   # o setor não roda no dia da agenda: o número da INLOG é só desta coleta
            if extra:
                o["pct"] = max(o["pct"], extra.get("PorcentagemRound") or 0)
            print("   ", cod, "coleta de hoje lançada na agenda de", ontem, "na INLOG", "(junto com o registro de hoje)" if extra else "")
        if so_velho:   # só havia controle de outro dia: hoje o setor ainda não saiu
            print("   ", cod, "só tem controle de outro dia na INLOG:", n_velho, "→ aguardando")
            o.update(sit="AGUARDANDO", pct=0, ult=None, pos=None)
        # Ponto inicial da rota: 1º ponto de GPS dentro do setor a partir da entrada no setor (INLOG).
        te = dt.datetime.fromisoformat(o["_ent"][:19]) if o.get("_ent") else None
        cand = sorted(p for tr in trilhas.values() for p in tr if te is None or p[0] >= te)
        noset = [p for p in cand if o["ring"] and any(dentro(p[1], r) for r in o["ring"])]
        # o pátio da garagem pode ficar dentro do setor (Pirenópolis 2000): parado lá ainda não é o início da rota
        fora_g = [p for p in noset if not (gar and dist_m(p[1], gar) <= RAIO_GARAGEM)]
        p = (fora_g or noset or (cand if te else []) or [None])[0]
        if p:
            o["ini"] = [round(p[1][0], 5), round(p[1][1], 5), p[0].strftime("%H:%M")]
        o["dist"] = andou(trilhas, km_pt)[0]
        # Rastreio do GPS (o mesmo que a INLOG desenha), um por veículo, sem pontos repetidos
        o["gps"] = []
        for v, tr in trilhas.items():
            u = sorted(dict(tr).items())
            if gar:   # tira o tempo parado na garagem antes de sair e depois de voltar (não é tempo no setor)
                while u and dist_m(u[0][1], gar) <= RAIO_GARAGEM:
                    u.pop(0)
                while u and dist_m(u[-1][1], gar) <= RAIO_GARAGEM:
                    u.pop()
            if len(u) > 1:
                o["gps"].append([v, u[0][0].strftime("%H:%M"), u[-1][0].strftime("%H:%M"), *rastro_com_hora(u, dia)])
        if madruga and n_ontem and te and te < MADRUGADA(dia):
            o["cedo"] = te.strftime("%H:%M")
        o["_tr"] = {v: (min(t for t, _ in tr), max(t for t, _ in tr)) for v, tr in trilhas.items() if tr}
        if at != "final":   # posição mais recente de cada caminhão do setor e a velocidade média dos últimos 10 min (placa no mapa)
            o["vivo"] = []
            for v, pts_v in trv.items():
                u_ = sorted(pts_v, key=lambda p: p[0])
                if not u_:
                    continue
                tl = u_[-1][0]
                rec = [p for p in u_ if (tl - p[0]).total_seconds() <= 600]
                h_ = (rec[-1][0] - rec[0][0]).total_seconds() / 3600
                km_ = sum(dist_m(a[1], b[1]) for a, b in zip(rec, rec[1:])) / 1000
                o["vivo"].append([v, round(u_[-1][1][0], 5), round(u_[-1][1][1], 5), tl.strftime("%H:%M"), round(u_[-1][2] or 0), round(km_ / h_) if h_ >= .05 else None])
        sai = []
        for v, tr in (trilhas.items() if gar else []):
            a, b, c0 = garagem(tr, gar)
            o.setdefault("_gv", {})[v] = [a, b]   # saída e retorno deste caminhão (o apoio pelo GPS não passa desses limites)
            if a or c0:
                sai.append((a, b, c0, v))
            if c0:
                print("   ", cod, v, "1º ponto %s a %d m da garagem" % (c0.strftime("%H:%M"), dist_m(sorted(tr)[0][1], gar)),
                      "· saída", a and a.strftime("%H:%M"), "· retorno", b and b.strftime("%H:%M"))
        sd, vt, r0 = saida_setor(sai)
        if sd:
            o["saida"], o["volta"] = sd, vt
        elif r0:
            o["rast0"] = r0   # GPS já começou fora da garagem: a saída vem do histórico completo do caminhão (garagem_hist)
        o["vel"] = vel_media(*coleta_no_setor(trilhas, lambda q: not (gar and dist_m(q, gar) <= RAIO_GARAGEM) and any(dentro(q, r) for r in o["ring"])))
        o["dist"] = round(o["dist"], 1)
        if x.get("CodigoSetor"):
            try:
                o["lin"], o["pctmapa"], o["rotas"], o["dsl"], parte = rota_inlog(s, x["CodigoSetor"], dia_x, bool(x.get("Controle")), dia)
                if parte and dia >= DUPLA_DESDE and x.get("Controle") and o["pctmapa"] is not None and not o.get("agd") and not so_velho:
                    o["pr"] = o["pctmapa"]   # percentual da INLOG só na rota do dia da semana
                if trv and o["lin"]:
                    am = []
                    o["pgps"] = cobertura(o["lin"], trv, amostra=am)   # percentual executado medido pelo GPS
                    if at != "final" and o["pgps"] is not None and o["pgps"] < 95:
                        try:
                            o.update(previsao(o["lin"], trv, o["pgps"]))   # corrida contra o relógio
                            if o.get("ritmo") is not None:
                                print("   ", cod, "previsão de 95%:", o.get("eta"), "· ritmo", o["ritmo"], "%/h · compactações", len(o.get("cpt") or []))
                        except Exception as e:
                            print("  previsão", cod, "falhou:", e)
                    if at == "final" or o["sit"] not in ("ATIVO", "AGUARDANDO"):   # setor encerrado
                        o.update(ruas_faltando(am))   # ruas da rota por onde o GPS não passou coletando
                    if at != "final" and (o["pgps"] or 0) < 95:
                        try:   # diagnóstico das regras do rastreio (só no log)
                            fim = max(t for tr in trv.values() for t, _, _ in tr)
                            print("    diag", cod, o["veic"], diag_cobertura(o["lin"], trv), "· último GPS do controle", fim.strftime("%H:%M"),
                                  "· INLOG fechou", sorted(f[0][11:16] for f in o.get("_fins") or []), "· ruas sem coleta", (o.get("nf") or [])[:8])
                        except Exception as e:
                            print("    diag", cod, "falhou:", e)
            except SystemExit:
                raise
            except Exception as e:   # sem rota programada: o card continua funcionando
                print("  rota", cod, "indisponível:", e)
            if (not x.get("Controle") or so_velho) and not o["pct"] and o["lin"]:
                pend.append((o, dia if so_velho else dia_x))   # a INLOG não registrou o setor hoje: confere no GPS depois de ler todos os controles
        if at != "final" and trilhas:
            try:
                o.update(estado_gps(o, trilhas, gar, ater0))   # onde o rastreio deixou o caminhão (status no painel)
            except Exception as e:
                print("  estado do GPS", cod, "falhou:", e)
        o.pop("_ent", None)
        o["_trv"] = trv
        setores.append(o)
        print(cod, o["sit"], o["pct"], o["veic"], o["entrada"], o["dist"], "km", "rota:", o.get("rotas"), "mapa:", o.get("pctmapa"), "%", "gps:", o.get("pgps"), "%")
    ater = tuple(cad["aterro"]) if cad.get("aterro") else None
    for o in setores:   # hoje, setor fechado pela INLOG abaixo de 95%: o que o caminhão fez depois (GPS + geocercas)
        fins = o.pop("_fins", None)
        if o["sit"] == "EXECUTADO" and o["pct"] < 95 and fins and at != "final" and max(fins)[0][:10] >= dia:
            try:
                o["pe"] = apos_fechar(s, o, max(fins), setores, gar, ater, at != "final")
                print("   ", o["s"], "fechado pela INLOG às", o["pe"]["f"], "com", o["pct"], "% →", o["pe"])
            except SystemExit:
                print("  histórico do veículo", o["s"], "indisponível")
            except Exception as e:
                print("  depois do fechamento", o["s"], "falhou:", e)
    try:
        garagem_hist(s, setores, gar, dia, at)   # saída e retorno à garagem pelo GPS completo do caminhão
    except (SystemExit, Exception) as e:
        print("  garagem pelo histórico do veículo falhou:", e)
    m24 = lambda hm: None if not hm else int(hm[:2]) * 60 + int(hm[3:5]) + (1440 if hm < "04:00" else 0)
    for o in setores:
        o.pop("_cv", None)
        ini_, an_ = o.get("ini"), [list(r) + [r[0]] for r in o.get("ring") or [] if len(r) > 2]
        ent = m24(ini_[2]) if ini_ and an_ and any(dentro(ini_[:2], r) for r in an_) and not (gar and dist_m(ini_[:2], gar) <= RAIO_GARAGEM) else None
        if o.get("saida") and ent is not None and m24(o["saida"]) > ent:   # saída da garagem depois do 1º ponto do GPS dentro do setor: não pode
            print("   ", o["s"], "saída da garagem", o["saida"], "depois da entrada no setor → descartada")
            o.pop("saida")
        if o.get("saida") and o.get("entrada") and m24(o["entrada"]) < m24(o["saida"]):
            # A INLOG abriu o controle com o caminhão ainda na garagem (o pátio pode ficar dentro do setor): a entrada no
            # setor passa a ser o 1º ponto do GPS no setor fora da garagem, e o horário da INLOG fica à parte.
            o["einlog"] = o["entrada"]
            o["entrada"] = ini_[2] if ini_ and m24(ini_[2]) >= m24(o["saida"]) else None
            print("   ", o["s"], "entrada da INLOG", o["einlog"], "antes da saída da garagem", o["saida"], "→ entrada pelo GPS", o["entrada"])
        fim = m24(o.get("uset"))
        if o.get("volta") and fim is not None and m24(o["volta"]) < fim - 5:   # retorno antes do último ponto no setor: não pode
            print("   ", o["s"], "retorno à garagem", o["volta"], "antes do último ponto no setor → descartado")
            o["volta"] = None
    ctrl_min = {(v, t.replace(second=0)): d[t][2] for v, d in por_veic.items() for t in d}   # minuto em que o caminhão tinha controle (e de qual setor)
    aneis_cod = {x["s"]: [list(r) + [r[0]] for r in x.get("ring") or [] if len(r) > 2] for x in setores}
    memo = {}

    def ocupado(v, t, pos, meu):
        """Nesse minuto o caminhão tinha controle de outro setor na INLOG e o GPS confirma que ele estava nesse outro setor
        (polígono ou até 100 m da borda). Controle aberto no setor errado não segura o caminhão: vale o GPS."""
        c_ = ctrl_min.get((v, t.replace(second=0)))
        if not c_ or c_ == meu:
            return False
        rs = aneis_cod.get(c_)
        if not rs:
            return True
        k_ = (c_, round(pos[0], 4), round(pos[1], 4))
        if k_ not in memo:
            memo[k_] = any(dentro(pos, r) for r in rs) or any(dist_linha(pos, r) <= 100 for r in rs)
        return memo[k_]
    hoje, fila, pulou = at != "final", [], []
    h = int(at[:2]) if hoje and at[:2].isdigit() else 99
    antes_da_hora = lambda o: hoje and h < INICIO_TURNO.get(norm(o.get("turno")), 8) - 4 and not (norm(o.get("turno")) == "NOTURNO" and h < 4)
    fora, k = {"S": [], "c": [], "n": {}}, "%s|%s|fora" % (CID["slug"] + marca_fuso(), dia)
    ant = GPSX.get(k)   # no fechamento, serve para quem a INLOG não respondeu
    if hoje and ant and time.time() - ant["t"] < 540:
        fora = ant
    elif dia >= DUPLA_DESDE:
        try:
            na_grade = {o["s"] for o in setores}
            cat = {c: x for c, x in setores_recentes(s, dia).items() if c not in na_grade}
            an_cat = aneis_cidade(s, list(cat.values()), dia) if cat else {}
            anel = lambda c: [dec(r) for r in cad["setores"].get(c, {}).get("aneis", [])] if cad.get("setores") else an_cat.get(str(cat[c]["CodigoSetor"])) or []
            fora = fora_da_programacao(s, dia, setores, cams, cat, anel, ocupado, {idv(v): v for v in por_veic}, gar, ater, hoje, [o["s"] for o, _ in pend if antes_da_hora(o)], servico, tem_noite, adiante)
            if ant and fora["f"]:   # a INLOG não mandou o rastreio ou a rota agora: fica o que já se sabia desses caminhões
                novo = {o["s"]: o for o in fora["S"]}
                novo.update({o["s"]: o for o in ant["S"] if set(o["veic"]) & set(fora["f"]) and (o["s"] not in novo or (novo[o["s"]]["pgps"] or 0) < (o["pgps"] or 0))})
                fora["S"], fora["c"] = list(novo.values()), sorted({*fora["c"], *ant["c"]})
                fora["n"] = {**{v: a for v, a in ant["n"].items() if v in {idv(f) for f in fora["f"]}}, **fora["n"]}
        except (SystemExit, Exception) as e:
            print("  setores fora da programação: falhou:", type(e).__name__)
            fora = ant or fora
        if not hoje:
            fora["S"] = [{c: x for c, x in o.items() if c not in ("vivo", "ritmo", "eta")} for o in fora["S"]]
        else:
            GPSX[k] = dict(json.loads(json.dumps(fora)), t=time.time())
    cedo, noite = fora["c"], {v: dt.datetime.fromisoformat(a) for v, a in fora["n"].items()}
    for o, dia_o in pend:
        u = urls_passagens(o, dia_o, MAX_CAIXAS)
        k = "%s|%s|%s" % (CID["slug"] + marca_fuso(), dia_o, o["s"])
        if not u:
            pulou.append(o["s"] + ":sem rota")
            continue
        if antes_da_hora(o) and o["s"] not in cedo:
            pulou.append("%s:turno %s" % (o["s"], o.get("turno")))
            continue   # turno desse setor ainda não começou (confere a partir de 4 h antes do início, ou assim que um caminhão começa a coletar nele)
        if hoje and k in GPSX and time.time() - GPSX[k]["t"] < 540:   # hoje: confere cada setor no máximo a cada 10 min
            o.update(GPSX[k]["o"])
            pulou.append(o["s"] + ":conferido há pouco")
            continue
        fila.append((o, dia_o, u, k))
    if hoje and CID.get("slug") == "trindade":
        print("    GPS dos setores sem controle: confere", [f[0]["s"] for f in fila], "· pulou", pulou)
    buscar_varios(s, [x for f in fila for x in f[2]], n=4)
    for o, dia_o, u, k in fila:
        try:
            gps_sem_controle(s, dia_o, o, ocupado, hoje=hoje, frota=frota | {idv(v) for v in por_veic}, gar=gar, noite=noite, tem_noite=tem_noite or dia < DUPLA_DESDE, adiante=adiante)
            if hoje:
                GPSX[k] = {"t": time.time(), "o": {c: o[c] for c in CAMPOS_GPS if c in o} if o["sit"] == "GPS" else {}}
            if o["sit"] == "GPS":
                print(o["s"], "GPS", o["veic"], o["entrada"], "-", o.get("fim_gps"), o["dist"], "km", "gps:", o["pgps"], "%")
        except SystemExit:
            print("  passagens", o["s"], "indisponíveis")
        except Exception as e:
            print("  passagens", o["s"], "falharam:", e)
    # apoio pelo GPS nos setores com controle na INLOG (em andamento ou com GPS nas últimas 3 h; no fechamento, todos)
    agora_ = dt.datetime.now(TZ).replace(tzinfo=None)
    fila_a = []
    for o in setores:
        trv_o = o.get("_trv")
        if not trv_o or not o.get("lin") or not o.get("ring") or o["sit"] == "GPS":
            continue
        parado = hoje and o["sit"] != "ATIVO" and (agora_ - max(p[0] for tr in trv_o.values() for p in tr)).total_seconds() > 10800
        k = "%s|%s|%s|ap2" % (CID["slug"] + marca_fuso(), dia, o["s"])   # "ap2": o que foi guardado pela regra antiga (GPS do dia inteiro) não vale mais
        if hoje and k in GPSX and (parado or time.time() - GPSX[k]["t"] < 540):   # confere cada setor no máximo a cada 10 min (encerrado há 3 h: vale o último)
            des = lambda L: [(dt.datetime.fromisoformat(a), (b, c), e) for a, b, c, e in L]
            ach = [(x[0], des(x[1]), (dt.datetime.fromisoformat(x[2][0]), dt.datetime.fromisoformat(x[2][1])), des(x[3]), len(x) > 4 and x[4]) for x in GPSX[k]["a"]]
            if ach:
                aplicar_apoio(o, ach, dia, at, gar)
                APOIOS[0] += any(not x[4] for x in ach); APOIOS[1] += any(x[4] for x in ach)
            continue
        fila_a.append((o, k))
    buscar_varios(s, [u for o, _ in fila_a for u in urls_passagens(o, dia)], n=4)
    for o, k in fila_a:
        try:
            ach = apoio_gps(s, dia, o, frota | {idv(v) for v in por_veic}, gar, ocupado, ater, adiante)
            if hoje:
                ser = lambda L: [[x[0].isoformat(), x[1][0], x[1][1], x[2]] for x in L]
                GPSX[k] = {"t": time.time(), "a": [[v, ser(w), [ta.isoformat(), tb.isoformat()], ser(tl), f] for v, w, (ta, tb), tl, f in ach]}
            if ach:
                aplicar_apoio(o, ach, dia, at, gar)
                APOIOS[0] += any(not x[4] for x in ach); APOIOS[1] += any(x[4] for x in ach)
        except SystemExit:
            print("  apoio pelo GPS", o["s"], "indisponível")
        except Exception as e:
            print("  apoio pelo GPS", o["s"], "falhou:", e)
    na_grade = {o["s"] for o in setores}
    setores += [dict(o) for o in fora["S"] if o["s"] not in na_grade]   # guardado há pouco, e a macro pode ter sido aberta depois
    for o in setores:
        o.pop("_trv", None); o.pop("_tr", None); o.pop("_gv", None)
        if o.get("cedo"):
            horas_do_dia(o)
        conferir_inlog(o, dia)   # por último: o rastreio já está completo, com os caminhões de apoio
        acertar_previsao(o)
        if o.get("nc"):
            print("   ", o["s"], "INLOG", o["pct"], "% sem confirmação do rastreio (", o["pgps"], "%) → vale o rastreio")
    limpar_respostas()
    A = aterro(por_veic, tuple(cad["aterro"])) if cad.get("aterro") else None
    if A:
        try:
            saida_aterro(setores, por_veic, A)
        except Exception as e:
            print("  último ponto antes do aterro falhou:", e)
    if at != "final":   # dia em andamento: a grade só liga o setor realizado quando a INLOG fecha o dia; os códigos vêm do detalhe do setor
        fim_gps = {o["s"] for o in setores if not o.get("cg")}   # todos os setores que ainda não têm a chegada à garagem apontada
        if fim_gps:
            try:
                lin_r = [{"Setor": x.get("Setor"), "CodigoSetorRealizado": c} for x in linhas if codigo(x.get("Setor")) in fim_gps
                         for c in (realizados.get(str(x.get("CodigoSetor"))) or ([x["CodigoSetorRealizado"]] if x.get("CodigoSetorRealizado") else []))]
                apt2 = apontamentos(s, lin_r, False, todos=True)
                for o in setores:
                    if o["s"] in fim_gps:
                        o.update(apt2.get(o["s"]) or {})
            except Exception as e:
                print("  apontamentos falharam:", type(e).__name__)
    return {"dia": dia, "at": at, "cidade": CID["nome"], "garagem": cad.get("garagem"), "S": setores, "jornada": CID.get("jornada", 440),
            "vc": 1,   # "vel" é a velocidade de coleta (dentro do setor); nos dias gravados sem esta marca, é a média do controle inteiro
            **({"sg": passou} if passou else {}),   # não vai para o arquivo (guardar_dia): quem compara com o dia guardado precisa saber
            **({"cf": 1} if dia >= DUPLA_DESDE else {}),   # o percentual da INLOG deste dia passou pela checagem dupla
            "aterro": A, "ph": assinatura(pesos), "ap": AP_V if at == "final" and apt is not None else 0}, gps_dia


# ---------------------------------------------------------------- peso da balança
def pesos_grade(linhas):
    """Peso da balança por setor (kg): soma das linhas da grade da INLOG com pesagem (uma linha por caminhão/controle do
    setor; campo Peso, o mesmo PesoTrena do setor realizado). Devolve {setor: {"kg": total, "pv": {caminhão: kg}}}."""
    P, vistos = {}, set()
    for x in linhas:
        kg = x.get("Peso")
        if not isinstance(kg, (int, float)) or kg <= 0:
            continue
        k = x.get("CodigoSetorRealizado") or (x.get("Setor"), x.get("Veiculo"), x.get("Controle"))
        if k in vistos:
            continue
        vistos.add(k)
        p = P.setdefault(codigo(x.get("Setor")), {"kg": 0, "pv": {}})
        v = x.get("Veiculo") or "?"
        p["kg"] += int(round(kg))
        p["pv"][v] = p["pv"].get(v, 0) + int(round(kg))
    return P


_PES = {"n": 0}   # consultas de pesagem por viagem feitas nesta execução


APONTA = {"SAIDA GARAGEM": "sg", "INICIO SETOR": "is", "FIM SETOR": "fs", "CHEG GARAGEM": "cg"}   # apontamentos (macros do motorista na INLOG)
APONTA_PRIMEIRO = ("sg", "is")   # com mais de um caminhão: a primeira saída e o primeiro início; o último fim e a última chegada
AP_V = 2                         # versão dos apontamentos no histórico (2: com saída da garagem e início do setor)


def ler_apontamentos(j):
    """Do retorno de CarregarAtividadesSetor: hora (HH:MM) do último FIM SETOR e do último CHEG GARAGEM."""
    out = {}
    for a in j if isinstance(j, list) else []:
        k = APONTA.get(norm(a.get("DescricaoFormatada") or a.get("DescricaoValorValido") or ""))
        dh = a.get("DataHora") or ""
        if k and len(dh) >= 16 and dh > out.get(k + "_", ""):
            out[k + "_"], out[k] = dh, dh[11:16]
    return {k: v for k, v in out.items() if not k.endswith("_")}, {k[:-1]: v for k, v in out.items() if k.endswith("_")}


APONTA_LOTE = 25       # coleta ao vivo: setores novos consultados por ciclo (o resto fica para os próximos)
APONTA_ESPERA = 1800   # coleta ao vivo: consulta de apontamentos que falhou só tenta de novo depois de 30 min


def apontamentos(s, linhas, final, estrito=False, todos=False):
    """Fim do setor e chegada à garagem de cada setor, pelos apontamentos do motorista na INLOG (o último entre os
    caminhões do setor). Dia fechado: consulta todos os setores realizados (a macro pode ter sido editada depois).
    Hoje: os já executados na INLOG e (todos=True) as linhas que a coleta mandou (setores que já voltaram à garagem
    pelo GPS); fica guardado, e quem ainda não tem o FIM SETOR é consultado de novo a cada 30 min."""
    arq = os.path.join(CACHE, "apontamentos%s.json" % marca_fuso())
    try:
        memo = {} if final else json.load(open(arq))
    except Exception:
        memo = {}
    alvo = [(codigo(x.get("Setor")), str(x["CodigoSetorRealizado"])) for x in linhas if x.get("CodigoSetorRealizado")
            and (final or todos or (x.get("Situacao") or "").strip() == "EXECUTADO")]
    falta = sorted({c for _, c in alvo if c not in memo or (not final and "cg" not in memo[c])})
    if not final:   # ao vivo não pode atrasar o ciclo: lote pequeno, sem repetir na hora a consulta que falhou
        arq_f = os.path.join(CACHE, "apontamentos_falhas%s.json" % marca_fuso())
        try:
            falhas = json.load(open(arq_f))
        except Exception:
            falhas = {}
        agora_ = time.time()
        falta = [c for c in falta if agora_ - falhas.get(c, 0) > APONTA_ESPERA][-APONTA_LOTE:]   # os mais novos primeiro
    _CONS["ap"] += len(falta)
    buscar_varios(s, [ATIV.format(c=c) for c in falta], timeout=90 if final else 30)
    for c in falta:
        j = _RESP.get(ATIV.format(c=c))   # fica no _RESP: a pesagem por viagem usa a mesma resposta
        if isinstance(j, list):
            memo[c] = ler_apontamentos(j)[1]
        if not final and "cg" not in (memo.get(c) or {}):   # falhou ou ainda sem chegada à garagem: tenta de novo daqui a 30 min
            falhas[c] = agora_
    if not final and falta:
        try:
            gravar_json({c: t for c, t in falhas.items() if agora_ - t < 86400}, arq_f)
        except Exception:
            pass
    if estrito and any(c not in memo for c in falta):
        _CONS["f"] += 1   # o dia já fechado não é trocado por um sem os apontamentos
        raise RuntimeError("apontamentos incompletos")   # alguma consulta falhou: o dia fica para outra vez
    out = {}
    for cod, c in alvo:
        for k, dh in (memo.get(c) or {}).items():
            o_ = out.setdefault(cod, {})
            if k + "_" not in o_ or (dh < o_[k + "_"] if k in APONTA_PRIMEIRO else dh > o_[k + "_"]):
                o_[k + "_"], o_[k] = dh, dh[11:16]
    if not final:   # dia em andamento: setor com realizado ainda não consultado fica para depois; com um ainda sem FIM SETOR (outro turno ou caminhão), sem fim nem chegada
        falt = {cod for cod, c in alvo if c not in memo}
        inc = {cod for cod, c in alvo if c in memo and "is" in memo[c] and "fs" not in memo[c]}
        out = {cod: ({k: v for k, v in d.items() if k[:2] not in ("fs", "cg")} if cod in inc else d) for cod, d in out.items() if cod not in falt}
    if not final:
        try:
            lim = (dt.datetime.now(TZ) - dt.timedelta(days=2)).isoformat()[:10]
            gravar_json({c: v for c, v in memo.items() if any(x >= lim for x in v.values()) or not v}, arq)
        except Exception:
            pass
    return {cod: {k: v for k, v in d.items() if not k.endswith("_")} for cod, d in out.items()}


def pesagens(s, linhas, teto=None):
    """Peso de cada viagem ao aterro: a INLOG registra no setor realizado um apontamento PESO por descarga (o ticket da
    balança) e a grade só traz a soma. Devolve {setor: [[hora, kg, caminhão], ...]} dos setores pesados. Cada setor
    realizado é consultado uma vez para cada peso da grade (fica em cache). Com teto: se faltarem mais consultas que
    isso, não consulta nada e devolve None (fica para a próxima execução)."""
    arq = os.path.join(CACHE, "pesagens%s.json" % marca_fuso())
    try:
        memo = json.load(open(arq))
    except Exception:
        memo = {}
    alvo = []
    for x in linhas:
        kg, csr = x.get("Peso"), x.get("CodigoSetorRealizado")
        if isinstance(kg, (int, float)) and kg > 0 and csr:
            alvo.append((codigo(x.get("Setor")), x.get("Veiculo") or "?", "%s|%d" % (csr, round(kg))))
    falta = list(dict.fromkeys(k for _, _, k in alvo if k not in memo))
    if teto is not None and len(falta) > max(teto, 0):
        return None
    urls = {k: ATIV.format(c=k.split("|")[0]) for k in falta}
    buscar_varios(s, list(urls.values()), n=6)
    num = lambda v: float(str(v).strip().replace(",", "."))
    for k, u in urls.items():
        j = _RESP.pop(u, None)
        _PES["n"] += 1
        if not isinstance(j, list):
            _CONS["f"] += 1   # nem por um sem o peso de cada viagem
            continue
        L = []
        for a in j:
            try:
                if norm(a.get("Descricao")) == "PESO" and num(a.get("ValorString")) > 0:
                    L.append([(a.get("DataHora") or "")[11:16], int(round(num(a["ValorString"])))])
            except (TypeError, ValueError):
                pass
        memo[k] = sorted(L)
    out = {}
    for cod, v, k in alvo:
        for h, kg in memo.get(k) or []:
            out.setdefault(cod, []).append([h, kg, v])
    try:
        gravar_json(memo, arq)
    except OSError:
        pass
    return {c: sorted(L, key=lambda p: (p[0] < "04:00", p[0])) for c, L in out.items()}


def assinatura(P):
    """Resumo curto dos pesos do dia, para saber se a INLOG lançou ou mudou alguma pesagem."""
    t = json.dumps({c: [p["kg"], sorted(p["pv"].items())] for c, p in P.items()}, sort_keys=True)
    return hashlib.sha1(t.encode()).hexdigest()[:10]


def cidade_pesa(idx, dia):
    """A cidade tem balança lançada na INLOG: algum dia dos últimos 30 com peso."""
    d0 = (dt.date.fromisoformat(dia) - dt.timedelta(days=30)).isoformat()
    return any(isinstance(v, dict) and (v.get("p") or 0) > 0 for d, v in idx["dias"].items() if d0 <= d <= dia)


def pesos_no_dia(dados, P, idx, PD=None):
    """Põe os pesos nos setores do dia (e o de cada viagem, PD) e marca se a cidade tem balança."""
    for x in dados.get("S") or []:
        x.pop("peso", None); x.pop("pv", None)
        if PD is not None:
            x.pop("pd", None)
        p = P.get(x.get("s"))
        if p:
            x["peso"], x["pv"] = p["kg"], p["pv"]
            if PD and PD.get(x.get("s")):
                x["pd"] = PD[x["s"]]
    dados["ph"] = assinatura(P)
    if cidade_pesa(idx, dados["dia"]) or any(x.get("peso") for x in dados.get("S") or []):
        dados["pesa"] = 1


def baixar_dia(d):
    """O arquivo do dia publicado no ramo dados, para baixar antes de pegar a trava. None se ele já está nesta máquina."""
    if os.path.exists(os.path.join(HIST, d + ".enc.json")):
        return None
    repo = os.environ.get("GITHUB_REPOSITORY", "torrelimpagyn/trindade-coleta")
    r = requests.get(RAW_HIST.format(repo=repo).rsplit("/", 1)[0] + "/" + d + ".enc.json?t=%d" % time.time(), timeout=30)
    r.raise_for_status()
    return r.json()


def abrir_dia(d, e=None):
    """Dados de um dia guardado no histórico da cidade: a cópia local, se houver; senão a publicada (e: já baixada)."""
    local = os.path.join(HIST, d + ".enc.json")
    if os.path.exists(local):
        e = json.load(open(local))
    elif e is None:
        e = baixar_dia(d)
    raw, _ = decifrar(e, senhas_abrir(funcao="hist"))
    return json.loads(raw)


def marca_chave():
    """A marca "k" dos dias gravados nesta rodada."""
    return CRIPTO_HIST if forte(senha_rodada()) else CRIPTO_V


def marcar_chave(v):
    """Dia aberto e gravado com a chave atual: leva a marca dela e perde a de arquivo que não abria."""
    v["k"] = marca_chave()
    v.pop("kf", None)
    v.pop("kx", None)


MX_V = 2   # versão da média/incompletos do calendário (2: rota com 95% arredondado não é incompleta)


def medias_dia(dados, v, sit):
    """Média e incompletos do dia no índice (calendário), pelo maior percentual de cada setor."""
    S = [x for x in dados["S"] if (x["sit"] != "AGUARDANDO" or x["pct"]) and not x.get("fp")]
    v["m"] = round(sum(pct_gps(x) for x in S) / len(S)) if S else None
    v["i"] = sum(1 for x in dados["S"] if encerrou(x, sit == "final") and not x.get("fp"))
    v["mx"] = MX_V


def regravar_pesos(d, P, idx, PD=None):
    """Abre o dia guardado no histórico, troca os pesos (e o de cada viagem) e grava de novo."""
    e = baixar_dia(d)
    with trava_indice():   # o processo de fundo pode ter refeito o dia agora: abre o que estiver no disco
        dados = abrir_dia(d, e)
        pesos_no_dia(dados, P, idx, PD)
        criptografar(json.dumps(dados, separators=(",", ":")).encode(), os.path.join(HIST, d + ".enc.json"), True, funcao="hist")
    v = idx["dias"][d]
    v["p"] = sum(x.get("peso") or 0 for x in dados["S"])
    v["ph"] = dados["ph"]
    if PD is not None:
        v["pd"] = 1
    marcar_chave(v)
    medias_dia(dados, v, situacao(v))


def atualizar_pesos(s, dia):
    """A pesagem da balança entra na INLOG depois que a rota termina (às vezes no dia seguinte). A cada execução confere o
    peso dos últimos PESO_DIAS dias (e, no tempo que sobrar, de alguns dias antigos ainda sem peso) e regrava só os dias
    em que alguma pesagem entrou ou mudou. Uma grade por dia serve para todas as cidades."""
    d0 = dt.date.fromisoformat(dia)
    recentes = [(d0 - dt.timedelta(days=k)).isoformat() for k in range(1, PESO_DIAS + 1)]
    lim = (d0 - dt.timedelta(days=PESO_LIMITE)).isoformat()
    idxs = dict(indices())
    antigos = []
    if time.time() - _T0 < ORCAMENTO - 20:
        antigos = sorted({d for ix in idxs.values() for d, v in ix["dias"].items() if lim <= d < recentes[-1]
                          and situacao(v) in ("final", "parcial") and ("ph" not in v or (v.get("p") and not v.get("pd")))}, reverse=True)[:PESO_ANTIGOS]
    datas = recentes + antigos
    viz = lambda d, k: (dt.date.fromisoformat(d) + dt.timedelta(days=k)).isoformat()
    buscar_varios(s, [GRID.format(d=d) for d in sorted({viz(d, k) for d in datas for k in (-1, 0, 1)})], n=4)
    presas = set()

    def grade(d):   # a que não veio não é pedida de novo a cada cidade
        if d in presas:
            raise RuntimeError("a grade acabou de falhar")
        try:
            return (pegar_json(s, GRID.format(d=d)) or {}).get("Data", {}).get("Data") or []
        except (SystemExit, Exception):
            presas.add(d)
            raise
    n = {"dias": 0, "falhas": 0, "pct": 0}
    mudou = set()
    for d in datas:
        try:
            linhas = grade(d)
        except (SystemExit, Exception):
            n["falhas"] += 1
            continue
        veio = lambda L: any(x.get("CodigoSetorRealizado") or x.get("PorcentagemRound") or x.get("Peso") for x in L)
        for slug in idxs:
            v = idxs[slug]["dias"].get(d)
            if situacao(v) not in ("final", "parcial"):
                continue
            usar_cidade(slug)
            lin_c = [x for x in linhas if da_cidade(x.get("MacroSetor"), x.get("Setor"))]
            tem = veio(lin_c) or "ph" not in v
            if situacao(v) == "final" and lin_c and tem:   # percentual da INLOG mudou depois que o dia fechou: refaz o dia
                ps = assin_pct(lin_c)
                if not v.get("ps"):
                    v["ps"] = ps
                    mudou.add(slug)
                elif v["ps"] != ps and not v.get("rf") and pode_refazer(v):
                    v["rf"], v["tv"] = 1, 0
                    n["pct"] += 1
                    mudou.add(slug)
            if na_regra(v):   # o peso fica no dia em que a coleta está
                try:
                    lin_c = linhas_da_coleta(d, grade(viz(d, -1)), linhas, grade(viz(d, 1)))
                except (SystemExit, Exception):
                    n["falhas"] += 1
                    continue
            if not tem and (not veio(lin_c) or sum(p["kg"] for p in pesos_grade(lin_c).values()) < (v.get("p") or 0)):
                continue   # a INLOG não devolveu a coleta deste dia agora: o peso guardado fica
            P = pesos_grade(lin_c)
            ph = assinatura(P)
            if v.get("ph") == ph and (v.get("pd") or not P):   # pesagem igual e já com o peso de cada viagem
                continue
            mudou.add(slug)
            if not P and "ph" not in v:   # dia sem pesagem e ainda sem conferência: só marca como conferido
                v["ph"], v["p"] = ph, 0
                continue
            if n["dias"] >= 20:   # muitos dias de uma vez (primeira execução): o resto fica para a próxima
                continue
            PD = pesagens(s, lin_c, teto=80 - _PES["n"]) if P else {}
            if PD is None:   # muitas consultas nesta execução: o peso de cada viagem deste dia fica para a próxima
                continue
            try:
                regravar_pesos(d, P, idxs[slug], PD)
                n["dias"] += 1
            except Exception:
                n["falhas"] += 1
                v["pf"] = v.get("pf", 0) + 1
                if v["pf"] >= 3:   # arquivo do dia com problema: desiste dele
                    v["ph"] = ph
        if d in antigos:
            _RESP.pop(GRID.format(d=d), None)
    for slug in mudou:
        usar_cidade(slug)
        salvar_indice(idxs[slug], dia)
    if n["pct"]:
        acordar_fundo()   # dia recente com percentual mudado: o processo de fundo refaz já
    print("pesos da balança: %(dias)d dias regravados, %(falhas)d falhas" % n, "· pesagens por viagem consultadas: %d" % _PES["n"],
          "· dias com percentual alterado na INLOG depois do fechamento: %d" % n["pct"])


def refazer_medias(dia, teto=30):
    """Média e incompletos do calendário dos dias guardados antes da regra do maior percentual: abre alguns dias por
    execução (só o índice muda; o arquivo do dia fica como está)."""
    feitos = 0
    for slug, idx in indices():
        if feitos >= teto or time.time() - _T0 >= ORCAMENTO - 30:
            break
        mudou = False
        for d, v in sorted(idx["dias"].items(), reverse=True):
            if feitos >= teto or time.time() - _T0 >= ORCAMENTO - 30:
                break
            if d >= dia or not isinstance(v, dict) or situacao(v) not in ("final", "parcial") or (v.get("mx") or 0) >= MX_V:
                continue
            feitos += 1
            try:
                medias_dia(abrir_dia(d), v, situacao(v))
                mudou = True
            except Exception:
                v["mx"] = MX_V   # arquivo do dia com problema: fica a média antiga
                mudou = True
        if mudou:
            salvar_indice(idx, dia)
    if feitos:
        print("médias do calendário refeitas pelo maior percentual:", feitos, "dias")


_FORA = {}   # índice que não abriu: hora em que falhou


def cidade_nova(repo):
    """O GitHub respondeu que a cidade não tem índice. É nova só se o ramo dados abre (o índice de Trindade está lá) e ela
    também não tem painel; senão é o GitHub que não está mostrando os arquivos agora."""
    st = lambda p: requests.get("https://raw.githubusercontent.com/%s/dados/%s?t=%d" % (repo, p, time.time() * 1000), timeout=20).status_code
    return CID["slug"] != "trindade" and st("hist/index.json") == 200 and st("c/%s/dados.enc.json" % CID["slug"]) == 404


def indice_hist():
    """Índice do histórico da cidade: o do disco ou, na primeira leitura de uma execução nova, o publicado no ramo dados.
    Leitura que falha não é histórico vazio (com o índice vazio, a publicação apagaria os dias guardados): tenta de novo
    e, se não voltar, para aqui, e a cidade fica para a próxima execução. Vazia, só a cidade que ainda não tem índice."""
    arq = os.path.join(HIST, "index.json")
    if os.path.exists(arq):
        return json.load(open(arq))
    if time.time() - _FORA.get(arq, 0) < (240 if FUNDO[0] else 3600):   # acabou de falhar: as outras etapas desta coleta não esperam por ele de novo
        raise RuntimeError("índice do histórico indisponível")
    repo = os.environ.get("GITHUB_REPOSITORY", "torrelimpagyn/trindade-coleta")
    esperas, sem = (0, 2, 5), 0
    for espera in esperas:
        if espera:
            time.sleep(espera)
        try:
            r = requests.get(RAW_HIST.format(repo=repo) + "?t=%d" % (time.time() * 1000), timeout=20)
            if r.ok:
                return r.json()
            sem += r.status_code == 404
        except Exception as ex:
            print("sem índice do histórico:", ex)
    try:
        if sem == len(esperas) and cidade_nova(repo):
            return {"dias": {}}
    except Exception as ex:
        print("sem índice do histórico:", ex)
    _FORA[arq] = time.time()
    raise RuntimeError("índice do histórico indisponível")


def indices():
    """(cidade, índice do histórico) de cada cidade, já apontada por usar_cidade(). A cidade com o índice fora do ar agora
    não entra: fica para a próxima execução, sem segurar as outras."""
    for slug in CIDADES:
        usar_cidade(slug)
        try:
            idx = indice_hist()
        except RuntimeError:
            continue
        yield slug, idx


def situacao(v):
    return v.get("s") if isinstance(v, dict) else v


def tem_coleta(v):
    """O dia já tem coleta guardada? Dia fechado sempre tem. Aberto: n são os setores com coleta e nf, os de fora da programação."""
    return isinstance(v, dict) and (v.get("s") == "final" or v.get("s") == "parcial" and bool(v.get("n") or v.get("nf")))


def linhas_grade(d):
    """Linhas da cidade na grade da INLOG do dia d, se ela já foi consultada nesta execução."""
    g = _RESP.get(GRID.format(d=d))
    return [x for x in ((g or {}).get("Data") or {}).get("Data") or [] if da_cidade(x.get("MacroSetor"), x.get("Setor"))]


# ---------------------------------------------------------------- volta dos dias que saíram do histórico
VOLTA_REPO = "https://github.com/" + os.environ.get("GITHUB_REPOSITORY", "torrelimpagyn/trindade-coleta") + ".git"

# Em 20/12 saíram os dias de antes de 21/10 (em Trindade, de antes de 22/08), que a coleta não busca
# sozinha: ela só volta 60 dias (120 em Trindade). A publicação das 04h06 de 18/12 (ANTIGOS_DE) ainda tinha todos.
ANTIGOS_DE = "41646b6a62cdcfefe9fc7a917ab2d59cac8d884e"
ANTIGOS_ATE = "2027-01-10"


def voltar_dias(dia, origem, ate, marca, texto, troca):
    """Uma vez por execução (marca, em cache/) e até o dia ate: põe de volta, com o arquivo e a marca do índice, os dias da
    publicação origem que não estão no histórico de agora, e os que troca(antes, agora) mandar trocar."""
    feito, n = os.path.join(CACHE, marca), 0
    if dia > ate or os.path.exists(feito):
        return
    with tempfile.TemporaryDirectory() as tmp:
        git = lambda *a: subprocess.run(("git", "-C", tmp) + a, check=True, capture_output=True, timeout=180).stdout
        git("init", "-q", "--bare")
        git("fetch", "-q", "--depth", "1", VOLTA_REPO, origem)
        for slug in CIDADES:
            usar_cidade(slug)
            de = "%s:%shist/" % (origem, CID.get("raiz", "c/%s/" % slug))
            if not git("ls-tree", origem, de.split(":")[1] + "index.json"):   # cidade que ainda não existia nessa publicação
                continue
            antes, idx = json.loads(git("cat-file", "blob", de + "index.json"))["dias"], indice_hist()
            voltam = {d for d, v in antes.items() if d not in idx["dias"] or troca(v, idx["dias"][d])}
            os.makedirs(HIST, exist_ok=True)
            for d in voltam:
                if situacao(antes[d]) in ("final", "parcial"):
                    with open(os.path.join(HIST, d + ".enc.json"), "wb") as f:
                        f.write(git("cat-file", "blob", de + d + ".enc.json"))
                idx["dias"][d] = antes[d]
            if voltam:
                salvar_indice(idx, dia, meus=voltam)
            n += len(voltam)
    gravar_json({"dias": n}, feito)
    print("%s: %d, 0 falhas" % (texto, n))


def trazer_dias_antigos(dia):
    """Os dias que saíram em 20/12, e os que tinham dados em 18/12 e depois se perderam por erro da INLOG ("re"). Dia que a
    INLOG confirmou sem coleta fica como está."""
    voltar_dias(dia, ANTIGOS_DE, ANTIGOS_ATE, "antigos.json", "dias antigos de volta ao histórico",
                lambda antes, agora: situacao(antes) == "final" and isinstance(agora, dict) and bool(agora.get("re")))


# ---------------------------------------------------------------- horário de conclusão de cada rota (média dos últimos 6 meses)
CONCL_DIAS = 183       # janela da média
CONCL_LOTE = 60        # dias do histórico abertos por execução para montar a base (o resto fica para as próximas)
CONCL_V = 3            # versão da base (v3: hora do último trecho coletado da rota, não mais o último ponto no setor: refaz tudo)
CONCL_FRACAO = .98     # conclusão = hora em que 98% do que a rota teve de coletado já estava feito
CONCL_MIN = 12         # dias do histórico lidos por execução mesmo sem tempo sobrando (a base não fica parada nos horários de pico)
_CONCL = {}            # base de cada cidade já aberta nesta execução (None: não abriu)


def arq_conclusao():
    """Base com o horário em que cada rota terminou em cada dia (criptografada, publicada no ramo dados)."""
    return os.path.join(AQUI, "..", "docs", "c", CID["slug"], "conclusao.enc.json")


def base_conclusao():
    """{"d": {dia: {setor: [HH:MM em que saiu do setor, maior percentual]}}}: a cópia desta execução, a local ou a publicada."""
    slug = CID["slug"]
    if slug in _CONCL:
        return _CONCL[slug] or {"v": CONCL_V, "d": {}}
    arq, i = arq_conclusao(), 0
    local = os.path.exists(arq)
    try:
        st, e = ("veio", json.load(open(arq))) if local else publicado("c/%s/conclusao.enc.json" % slug, timeout=15)
        if st == "falhou":
            raise RuntimeError("fora do ar")
        if st == "veio":
            raw, i = decifrar(e, senhas_abrir(funcao="hist"))
            C = json.loads(raw)
        else:   # a cidade ainda não tem a base
            C = None
    except Exception as ex:   # não leu agora: segue sem a média, e ninguém grava por cima do que está publicado
        print("base da conclusão: falhou (%s)" % type(ex).__name__)
        _CONCL[slug] = None
        return {"v": CONCL_V, "d": {}}
    if not isinstance(C, dict) or C.get("v") != CONCL_V:
        C = {"v": CONCL_V, "d": {}}
    _CONCL[slug] = C
    if i or not local:   # guarda a cópia local, com a chave atual: as próximas execuções deste job não baixam de novo
        try:
            criptografar(json.dumps(C, separators=(",", ":")).encode(), arq, True, funcao="hist")
        except Exception:
            pass
    return C


def hora_conclusao(x, gar):
    """Hora (HH:MM) em que a rota foi concluída: quando o caminhão coletou o último trecho novo da rota programada.
    Pelo rastreio guardado com o dia ([veículo, início, fim, pontos, horas], de todos os caminhões da rota), cada pedaço
    da rota recebe a hora em que o GPS passou nele pela primeira vez em ritmo de coleta (até VEL_COLETA, fora da garagem).
    A conclusão é a hora em que CONCL_FRACAO do que foi coletado já estava feito: a volta para o aterro ou para a garagem
    passando por um pedaço da rota não empurra a hora. Sem rota programada, não há hora de conclusão."""
    lin = x.get("lin") or []
    if not lin:
        return None
    xy = lambda p: (p[1] * 111320 * C, p[0] * 110574)
    G = 25.0   # metros: grade em que o GPS marca a rota (a célula e as vizinhas, como o raio do rastreio)
    g0 = xy(gar) if gar else None
    cel = {}
    for g in x.get("gps") or []:
        if len(g) < 5 or not g[3] or not g[4]:
            continue
        seg, t = [], 0
        for v in str(g[4]).split(","):
            t += int(v, 36)
            seg.append(t)
        P = [xy(p) for p in dec(g[3])][:len(seg)]
        for k in range(len(P) - 1):
            a, b, ta = P[k], P[k + 1], seg[k]
            dt_ = seg[k + 1] - ta
            d = math.hypot(b[0] - a[0], b[1] - a[1])
            if dt_ <= 0 or dt_ > 600 or d / dt_ * 3.6 > VEL_COLETA:
                continue   # buraco no GPS ou caminhão andando rápido (só passando)
            n = max(1, int(d // G))
            for jj in range(n + 1):
                f = jj / n
                q = (a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)
                if g0 and math.hypot(q[0] - g0[0], q[1] - g0[1]) <= RAIO_GARAGEM:
                    continue
                tq, ci, cj = ta + dt_ * f, int(q[0] // G), int(q[1] // G)
                for di in (-1, 0, 1):
                    for dj in (-1, 0, 1):
                        c_ = (ci + di, cj + dj)
                        if tq < cel.get(c_, 1e12):
                            cel[c_] = tq
    if not cel:
        return None
    feitos, tot = [], 0.0
    for _, pts in lin:
        P = [xy(q) for q in pts]
        for a, b in zip(P, P[1:]):
            L = math.hypot(b[0] - a[0], b[1] - a[1])
            n = max(1, int(math.ceil(L / G)))
            for jj in range(n):
                q = (a[0] + (b[0] - a[0]) * (jj + .5) / n, a[1] + (b[1] - a[1]) * (jj + .5) / n)
                tq = cel.get((int(q[0] // G), int(q[1] // G)))
                if tq is not None:
                    feitos.append((tq, L / n))
                    tot += L / n
    if not feitos or tot < 200:   # menos de 200 m de rota coletada: sem hora confiável
        return None
    feitos.sort()
    acc, alvo = 0.0, CONCL_FRACAO * tot
    for tq, l in feitos:
        acc += l
        if acc >= alvo:
            break
    m = int(tq) // 60
    return "%02d:%02d" % ((m // 60) % 24, m % 60)


def conclusoes_dia(dados, gar=None):
    """Hora em que cada rota do dia foi concluída (último trecho coletado, pelo rastreio) e o maior percentual dela."""
    out = {}
    for x in dados.get("S") or []:
        if x.get("fp") or (x.get("sit") == "AGUARDANDO" and not pct_gps(x)):
            continue
        try:
            h = hora_conclusao(x, gar)
        except Exception:
            h = None
        if h:
            out[x["s"]] = [h, round(pct_gps(x))]
    return out


def media_conclusao(C, dia):
    """Média do horário de conclusão de cada rota no mesmo dia da semana do dia de referência (as segundas com as segundas
    etc.), nos últimos CONCL_DIAS dias: dos dias em que ela foi concluída (95% ou mais); com menos de 3 desses, de todos
    os dias em que rodou. {setor: [HH:MM, dias, "c" concluídos | "t" todos]}."""
    m24 = lambda hm: int(hm[:2]) * 60 + int(hm[3:5]) + (1440 if hm < "04:00" else 0)   # turno da noite passa da meia-noite
    lim = (dt.date.fromisoformat(dia) - dt.timedelta(days=CONCL_DIAS)).isoformat()
    sem = dt.date.fromisoformat(dia).weekday()
    por = {}
    for d, sets in C.get("d", {}).items():
        if not (lim <= d < dia) or dt.date.fromisoformat(d).weekday() != sem:
            continue
        soma = desvio_fuso() if na_hora_da_cidade(str(C.get("dv", {}).get(d) or 0).split("|")[0]) else 0   # dia que ainda não foi refeito
        for cod, (h, p) in sets.items():
            if soma:
                m = (int(h[:2]) * 60 + int(h[3:5]) + soma) % 1440
                h = "%02d:%02d" % (m // 60, m % 60)
            por.setdefault(cod, []).append((m24(h), p))
    out = {}
    for cod, L in por.items():
        ok = [m for m, p in L if p >= 95]
        usa, tipo = (ok, "c") if len(ok) >= 3 else ([m for m, _ in L], "t")
        if len(usa) >= 3:
            m = round(sum(usa) / len(usa)) % 1440
            out[cod] = ["%02d:%02d" % (m // 60, m % 60), len(usa), tipo]
    return out


def atualizar_conclusao(dia):
    """Completa a base do horário de conclusão com os dias fechados do histórico, em rodízio entre as cidades e aos poucos:
    primeiro os do mesmo dia da semana de hoje (é a média que o painel mostra agora), depois os dos dias seguintes,
    os mais recentes primeiro. Lê no mínimo CONCL_MIN dias por execução; com tempo sobrando, até CONCL_LOTE."""
    lim = (dt.date.fromisoformat(dia) - dt.timedelta(days=CONCL_DIAS)).isoformat()
    fila, gars, mudou, vers = {slug: [] for slug in CIDADES}, {}, set(), {}
    for slug, idx in indices():
        C = base_conclusao()
        if not _CONCL.get(slug):   # a base não abriu agora: a cidade fica para a próxima execução
            continue
        dv = C.setdefault("dv", {})   # versão do dia no histórico quando foi lido (dia refeito depois é lido de novo)
        velhos = [d for d in C["d"] if d < lim]
        for d in velhos:
            del C["d"][d]
            dv.pop(d, None)
        if velhos:
            mudou.add(slug)
        sem = dt.date.fromisoformat(dia).weekday()
        vers[slug] = {d: "%s|%s" % (v.get("v", 0), v.get("rt", 0)) for d, v in idx["dias"].items()
                      if lim <= d < dia and situacao(v) == "final" and isinstance(v, dict)}
        falta = [d for d, vv in vers[slug].items() if d not in C["d"] or (dv.get(d) != vv and (vv.split("|")[1] != "0" or float(vv.split("|")[0]) >= VERSAO_HIST))]
        fila[slug] = sorted(sorted(falta, reverse=True), key=lambda d: (dt.date.fromisoformat(d).weekday() - sem) % 7)
        cad = cad_cidade()
        gars[slug] = tuple(cad["garagem"]) if cad.get("garagem") else None
    lidos = falhas = 0
    acabou = lambda: lidos >= CONCL_LOTE or (lidos >= CONCL_MIN and time.time() - _T0 >= ORCAMENTO - 45) or time.time() - _T0 >= 270
    while not acabou() and any(fila.values()):
        for slug in CIDADES:
            if acabou():
                break
            if not fila[slug]:
                continue
            d = fila[slug].pop(0)
            usar_cidade(slug)
            lidos += 1
            try:
                dados = abrir_dia(d)
            except Exception as e:
                falhas += 1
                if isinstance(e, ValueError) or getattr(getattr(e, "response", None), "status_code", 0) == 404:
                    base_conclusao()["d"][d] = {}   # arquivo do dia com problema: fica sem esse dia
                    mudou.add(slug)
                continue   # erro de rede: tenta de novo na próxima execução
            base_conclusao()["d"][d] = conclusoes_dia(dados, gars[slug])
            base_conclusao()["dv"][d] = vers[slug].get(d, 0)
            mudou.add(slug)
    for slug in CIDADES:
        if slug in mudou:
            usar_cidade(slug)
            criptografar(json.dumps(base_conclusao(), separators=(",", ":")).encode(), arq_conclusao(), True, funcao="hist")
    if lidos:
        print("horário de conclusão das rotas: %d dias lidos, faltam %d, %d falhas" % (lidos, sum(len(f) for f in fila.values()), falhas))


def guardar_dia(dados, sit, idx):
    dados.pop("sg", None)
    S = [x for x in dados["S"] if x["sit"] != "AGUARDANDO" or x["pct"]]
    lin_g = linhas_grade(dados["dia"])
    extra = {"rt": int(time.time()), "cf": CF_V}   # hora em que o dia foi montado (a junção do índice fica com a mais nova) e a regra do percentual
    if lin_g:
        extra["ps"] = assin_pct(lin_g)
    if not S and sit == "final":   # dia sem coleta registrada na INLOG
        idx["dias"][dados["dia"]] = dict({"s": "vazio", "v": versao()}, **extra)
        return
    if cidade_pesa(idx, dados["dia"]) or any(x.get("peso") for x in dados["S"]):
        dados["pesa"] = 1   # cidade com balança: o painel e o relatório mostram o peso (e "aguardando pesagem")
    os.makedirs(HIST, exist_ok=True)
    criptografar(json.dumps(dados, separators=(",", ":")).encode(), os.path.join(HIST, dados["dia"] + ".enc.json"), True, funcao="hist")
    nf = sum(1 for x in S if x.get("fp"))
    S = [x for x in S if not x.get("fp")]   # setor fora da programação do dia não entra na média nem na contagem do dia
    inc = sum(1 for x in dados["S"] if encerrou(x, sit == "final") and not x.get("fp"))
    idx["dias"][dados["dia"]] = dict({"s": sit, "m": round(sum(pct_gps(x) for x in S) / len(S)) if S else None, "n": len(S), "i": inc, "v": versao(),
                                      "p": sum(x.get("peso") or 0 for x in dados["S"]), "ph": dados.get("ph"), "pd": 1, "mx": MX_V, "k": marca_chave()}, **extra)   # sem rota programada: sem média (não é 0%)
    if nf:
        idx["dias"][dados["dia"]]["nf"] = nf
    if dados.get("ap"):
        idx["dias"][dados["dia"]]["ap"] = dados["ap"]   # versão dos apontamentos que o dia já tem


def cad_cidade():
    if CID.get("cad"):
        return json.load(open(os.path.join(AQUI, CID["cad"])))
    return {"garagem": CID.get("garagem"), "aterro": CID.get("aterro"), "setores": None}


_TRAVAS = {}   # travas que este processo já tem: arquivo -> quantas vezes


@contextlib.contextmanager
def trava_indice():
    """Trava do histórico da cidade atual, entre a coleta e o processo de fundo: quem grava um dia e o índice dele fica com
    ela do começo ao fim. O mesmo processo pode pedir de novo o que já tem."""
    import fcntl
    os.makedirs(CACHE, exist_ok=True)
    arq = os.path.join(CACHE, "indice-%s.lock" % CID.get("slug", "x"))
    if _TRAVAS.get(arq):   # abrir e travar de novo esperaria por si mesmo
        _TRAVAS[arq] += 1
        try:
            yield
        finally:
            _TRAVAS[arq] -= 1
        return
    with open(arq, "w") as f:   # fechar o arquivo solta a trava
        fcntl.flock(f, fcntl.LOCK_EX)
        _TRAVAS[arq] = 1
        try:
            yield
        finally:
            _TRAVAS[arq] = 0


def salvar_indice(idx, dia, meus=None):
    """Grava o índice do histórico da cidade. A coleta e o processo de fundo que refaz o histórico gravam o mesmo índice:
    com a trava, cada um junta o que está no disco. O processo de fundo (meus = dias que ele mudou) fica com o disco e
    troca só os dias dele; a coleta fica com o dela, menos os dias que o outro refez numa versão mais nova."""
    limite = (dt.date.fromisoformat(dia) - dt.timedelta(days=DIAS_HIST)).isoformat()
    for d in [d for d in idx["dias"] if d < limite]:
        idx["dias"].pop(d)
        try:
            os.remove(os.path.join(HIST, d + ".enc.json"))
        except OSError:
            pass
    os.makedirs(HIST, exist_ok=True)
    arq = os.path.join(HIST, "index.json")
    with trava_indice():
        try:
            tudo = json.load(open(arq))
            disco, man = tudo.get("dias") or {}, tudo.get("manual") or []
        except Exception:
            disco, man, meus = {}, [], None   # execução nova, ainda sem índice no disco: vale o idx inteiro (o que está publicado)
        ver = lambda v: v.get("v", 0) if isinstance(v, dict) else 0
        erro = lambda v: isinstance(v, dict) and (v.get("s") == "erro" or v.get("re"))
        if meus is not None:
            dias = {d: v for d, v in disco.items() if d >= limite}
            dias.update({d: idx["dias"][d] for d in meus if d in idx["dias"]})
        else:
            dias = dict(idx["dias"])
            for d, v in disco.items():
                if d < limite:
                    continue
                m = dias.get(d)
                novo = isinstance(v, dict) and isinstance(m, dict) and (v.get("rt") or 0) > (m.get("rt") or 0) and (not erro(m) or v.get("s") == "final")
                if m is None or novo or (ver(v) > ver(m) and (not erro(m) or ver(v) >= versao())):
                    dias[d] = v
                elif isinstance(v, dict) and isinstance(m, dict) and ver(v) == ver(m) and (m.get("rt") or 0) <= (v.get("rt") or 0):
                    if (v.get("tf") or 0) > (m.get("tf") or 0):   # ele desistiu do dia por agora: a contagem dele é a que vale
                        cont = ("t", "tv", "tr", "tf", "rf", "ps")
                        dias[d] = m = {**{k: x for k, x in m.items() if k not in cont}, **{k: v[k] for k in cont if k in v}}
                    for k in ("ap", "rf", "cf", "cx"):   # marcas que o processo de fundo pôs enquanto a coleta trabalhava
                        if (v.get(k) or 0) > (m.get(k) or 0):
                            dias[d] = m = dict(m, **{k: v[k]})
                    if m.get("k") != v.get("k") == marca_chave():   # e o dia que ele passou para a chave atual
                        dias[d] = m = {k: x for k, x in m.items() if k not in ("kf", "kx")}
                        m["k"] = v["k"]
        idx["dias"] = dias
        if man or idx.get("manual"):
            idx["manual"] = sorted(set(man) | set(idx.get("manual") or []))   # pedidos de refazer já atendidos
        gravar_json(idx, arq, sort_keys=True)


def hoje_cidade(s, dia, agora):
    cad = cad_cidade()
    dados, gps_dia = montar(s, dia, cad, agora.strftime("%H:%M"))
    try:
        conferir_rotas(dia)
    except Exception as e:
        print("conferência das rotas: falhou (%s)" % type(e).__name__)
    try:
        dados["cm"] = media_conclusao(base_conclusao(), dia)   # horário médio de conclusão de cada rota (6 meses)
    except Exception as e:   # nunca derruba o painel
        print("conclusão média indisponível (%s)" % type(e).__name__)
    idx = indice_hist()
    if not dados["S"] and tem_coleta(idx["dias"].get(dia)):   # sem gravar por cima: o site fica com a última coleta boa
        raise RuntimeError("a INLOG devolveu vazio o dia de hoje, que já tem dados")
    with trava_indice():
        guardar_dia(dados, "parcial", idx)
        salvar_indice(idx, dia)
    if CID.get("ruas") or os.path.exists(arq_consulta()):
        try:
            dados["ruas"], dados["lista"] = historico_ruas(s, dia, gps_dia)
            if fuso_cidade():
                dados["hb"] = 1
        except SystemExit:
            raise
        except Exception as e:   # a consulta de ruas nunca derruba o painel
            print("histórico das ruas indisponível:", e)
    criptografar(json.dumps(dados, separators=(",", ":")).encode(), SAIDA)


def proximo_dia_antigo(idx, dia, feitos):
    if feitos >= NOVOS_POR_VEZ:
        return None
    for k in range(1, CID.get("dias_busca", DIAS_BUSCA) + 1):
        d = (dt.date.fromisoformat(dia) - dt.timedelta(days=k)).isoformat()
        v = idx["dias"].get(d)
        if isinstance(v, dict) and (time.time() - v.get("tg", 0) < 1800 or na_hora_da_cidade(v.get("v")) and not pode_refazer(v)):   # consulta sem resposta: nova tentativa em meia hora ou mais
            continue
        if isinstance(v, dict) and v.get("s") in ("vazio", "final") and (v.get("v", 1) >= versao() or k > REFAZ_DIAS.get(int(v.get("v", 1)), 10 ** 6)) \
                and not (v.get("e") and not v.get("re") and k <= 10):   # versões antigas são refeitas; dia que falhou: mais uma tentativa
            continue
        return d
    return None


# ---------------------------------------------------------------- alertas da frota (telemetria e rotograma)
ALERTAS_ARQ = os.path.join(AQUI, "..", "docs", "c", "alertas.enc.json")
SEM_GERAL = "sem_alertas_gerais"   # em CACHE: no formato novo não há arquivo geral, e a publicação (coleta.yml) tira o que estiver no ramo dados
ALERTAS_HORAS = 30      # horas de alertas no arquivo (o turno da noite atravessa a meia-noite)
# caminhão fora da grade de coleta: cidade pelo prefixo do identificador (sem pontos, traços e espaços)
PREFIXO_CIDADE = (("PIRI", "pirenopolis"), ("LUZ", "luziania"), ("VAL", "valparaiso"), ("TD", "trindade"), ("AR", "araguari"),
                  ("AQ", "ariquemes"), ("OC", "cidade-ocidental"), ("JD", "jandira"), ("JT", "jatai"), ("TM", "timoteo"))


def buscar_alarmes(s, periodo):
    """Alarmes pendentes do Sinótico de Veículos da INLOG num período (HOJE, ONTEM). Só consulta."""
    itens, pag = [], 1
    while True:
        r = s.post(ALARMES, json={"ContextoOrigem": "VEICULOS", "Periodo": periodo, "DataInicial": None, "DataFinal": None,
                                  "Pagina": pag, "TamanhoPagina": 500},
                   headers={"X-Requested-With": "XMLHttpRequest", "Accept": "application/json"}, timeout=90)
        j = r.json()
        itens += j.get("Itens") or []
        if pag >= (j.get("TotalPaginas") or 1) or pag >= 30:
            return itens
        pag += 1


def cidade_dos_caminhoes():
    """Caminhão -> cidade: grade da INLOG de hoje, de ontem e das últimas 2 semanas; senão, prefixo do identificador."""
    chave = {norm(c["chave"]): slug for slug, c in CIDADES.items()}
    idv = lambda v: re.sub(r"[^0-9A-Z]", "", norm(v))
    m = {}
    try:
        for pares in json.load(open(os.path.join(CACHE, "frota_grade.json"))).values():
            for c, v in pares:
                if c in chave:
                    m.setdefault(v, chave[c])
    except Exception:
        pass
    for u, g in list(_RESP.items()):
        if "CarregarGridPorData" not in u:
            continue
        for y in (g or {}).get("Data", {}).get("Data") or []:
            c = norm(y.get("MacroSetor")).split(" - ")[0].strip()
            if c in chave:
                for k in ("Veiculo", "Placa"):
                    if y.get(k):
                        m[idv(y[k])] = chave[c]

    def cid(ident, placa):
        for v in (idv(ident), idv(placa)):
            if v in m:
                return m[v]
        v = idv(ident)
        if v.endswith("LOC"):
            return "anapolis"
        for p, slug in PREFIXO_CIDADE:
            if v.startswith(p) and v[len(p):len(p) + 1].isdigit():
                return slug
        return ""
    return cid


def hora_do_alarme(ms, slug):
    """Hora do alarme (ms) corrigida para as cidades com outro fuso."""
    if slug not in FUSO_CIDADE:
        return ms
    d = dt.datetime.fromtimestamp(ms / 1000, TZ)
    return ms + int((d.utcoffset() - d.astimezone(FUSO_CIDADE[slug]).utcoffset()).total_seconds() * 1000)


def chegada_dos_alarmes(A, de_hoje, agora, consulta):
    """Hora (ms) em que cada alarme entrou na INLOG, que às vezes registra o alarme muito depois de ele acontecer: id -> hora.
    A INLOG não informa essa hora. O número do alarme segue a ordem de entrada, então ele entrou depois da hora dos de número
    menor (de dois caminhões, pelo menos: um só pode estar com o relógio adiantado); e o alarme de hoje que não estava na
    consulta anterior entrou depois dela. A primeira conta vale até o fim, mesmo que o alarme falte numa resposta da INLOG.
    A: alarmes [id, ms, tipo, crítico, veículo, ...]; de_hoje: ids da consulta de hoje; agora e consulta: ms desta rodada e do
    começo da consulta."""
    arq = os.path.join(CACHE, "alarmes_chegada.json")
    try:
        c = json.load(open(arq))
        antes, ja = c["t"], {int(k): int(v) for k, v in c["c"].items()}
    except Exception:   # primeira rodada da execução: as chegadas já calculadas estão nos arquivos publicados
        antes, ja = 0, chegadas_publicadas()
    ultimo, out = {}, {}   # ultimo: veículo -> hora do alarme mais novo dele
    for i, ms, v in sorted((a[0], a[1], a[4]) for a in A):
        if ms <= agora:
            ultimo[v] = max(ultimo.get(v, 0), ms)
        dois = sorted(ultimo.values())[-2:]
        out[i] = ja[i] if i in ja else max(ms, dois[0] if len(dois) > 1 else 0, antes if i in de_hoje else 0)
    guarda = {i: t for i, t in ja.items() if t > agora - ALERTAS_HORAS * 3600000}
    gravar_json({"t": consulta if de_hoje else antes, "c": {**guarda, **out}}, arq)   # consulta vazia pode ser falha da INLOG: não serve de referência
    return out


LOCAL_ARQ = os.path.join(CACHE, "alarmes_local.json")
LOCAL_LOTE = 160        # alarmes localizados por execução, os mais novos primeiro (cada consulta à INLOG leva ~2 s)
LOCAL_TEMPO = 45        # segundos, no máximo, localizando alarmes em cada execução (o resto fica para a próxima)
LOCAL_RUA_M = 60        # metros: até essa distância o alarme fica na rua mais próxima
_RUAS_LOCAL = {}        # cidade -> ruas para nomear o local dos alarmes (não confundir com _RUAS das ruas sem coleta)


def alertas_publicados(tira):
    """Junta o que a função tira de cada arquivo de alertas publicado, o de cada cidade e o dos caminhões sem cidade: o cache
    não passa de uma execução do workflow para a outra. O arquivo que não abre fica de fora."""
    def ler(slug):
        try:
            arq = os.path.join(AQUI, "..", "docs", "c", slug, "alertas.enc.json")
            e = json.load(open(arq)) if os.path.exists(arq) else publicado("c/%s/alertas.enc.json" % slug, (0,))[1]
            return tira(json.loads(decifrar(e, senhas_abrir(slug, "alertas"))[0]))
        except Exception:
            return {}
    with ThreadPoolExecutor(6) as ex:
        return {k: v for x in ex.map(ler, list(CIDADES) + ["_outras"]) for k, v in x.items()}


def locais_publicados():
    """Locais já achados (id -> [lat, lon, texto]): assim não é preciso consultar a INLOG de novo para os mesmos alarmes."""
    def tira(d):
        L = d.get("locais") or []
        return {str(a[0]): [a[6], a[7], L[a[8]] if 0 <= a[8] < len(L) else ""] for a in d.get("A") or [] if len(a) >= 9}
    return alertas_publicados(tira)


def chegadas_publicadas():
    """Horas de chegada já calculadas (id -> ms)."""
    return alertas_publicados(lambda d: {a[0]: a[1] + e * 1000 for a, e in zip(d.get("A") or [], d.get("E") or [])})


def ruas_da_cidade(slug):
    """Ruas e bairros da consulta de endereços da cidade (OpenStreetMap), para dar nome ao local do alarme."""
    if slug not in _RUAS_LOCAL:
        try:
            c = CIDADES[slug]
            d = json.load(open(os.path.join(AQUI, "..", "docs", c.get("raiz", "c/%s/" % slug), "consulta_dados.json"), encoding="utf-8"))
            ruas = d.get("streets") or []
            _RUAS_LOCAL[slug] = (ruas, indice_ruas(ruas)[1], d.get("bairros") or [], d.get("garagem") or c.get("garagem"), d.get("aterro") or c.get("aterro"))
        except Exception:
            _RUAS_LOCAL[slug] = None
    return _RUAS_LOCAL[slug]


def cidade_do_ponto(la, lo, exceto=""):
    """Cidade com a garagem mais perto do ponto (até 40 km): o caminhão de apoio ou reserva pode estar em outra cidade."""
    melhor = None
    for slug, c in CIDADES.items():
        if slug == exceto:
            continue
        g = c.get("garagem") or (ruas_da_cidade(slug) or [None] * 4)[3]
        if g:
            d = dist_m((la, lo), g)
            if d < 40000 and (melhor is None or d < melhor[0]):
                melhor = (d, slug)
    return melhor[1] if melhor else ""


def nome_do_local(slug, la, lo):
    """'Rua X · Bairro Y' (a rua mais próxima até LOCAL_RUA_M metros e o bairro), 'perto de Bairro Y' (longe das ruas
    da consulta), 'Garagem' ou 'Aterro'; '' se não achar nada."""
    R = ruas_da_cidade(slug) if slug else None
    if not R:
        return ""
    ruas, cel, bairros, garagem, aterro = R
    for nome, p in (("Garagem", garagem), ("Aterro", aterro)):
        if p and dist_m((la, lo), p) <= 250:
            return nome
    c0, melhor = (round(la / CELULA), round(lo / CELULA)), None
    for di in (-2, -1, 0, 1, 2):
        for dj in (-2, -1, 0, 1, 2):
            for pla, plo, idx in cel.get((c0[0] + di, c0[1] + dj), ()):
                d = dist_m((la, lo), (pla, plo))
                if melhor is None or d < melhor[0]:
                    melhor = (d, idx)
    rua, bairro = ("", "") if not melhor or melhor[0] > LOCAL_RUA_M else (ruas[melhor[1]][0], ruas[melhor[1]][1])
    if not bairro and bairros:
        b = min(bairros, key=lambda x: dist_m((la, lo), (x[1], x[2])))
        if dist_m((la, lo), (b[1], b[2])) < 1600:
            bairro = b[0]
    if not rua:
        return "perto de " + bairro if bairro else ""   # fora das ruas da consulta (rodovia, zona rural)
    return rua + (" · " + bairro if bairro else "")


def localizar_alarmes(s, A, cidade_veic):
    """Local de cada alarme (onde foi gerado), consultado na INLOG uma vez só por alarme: [lat, lon, 'Rua · Bairro'].
    A: alarmes [id, ms, ..., veículo]; cidade_veic: índice do veículo -> cidade. Devolve (locais, quantos achados agora)."""
    try:
        loc = json.load(open(LOCAL_ARQ))
    except Exception:
        loc = locais_publicados()
    ids = {str(a[0]): a for a in A}
    loc = {k: v for k, v in loc.items() if k in ids}
    faltam = [a[0] for a in sorted(A, key=lambda a: -a[1]) if str(a[0]) not in loc][:LOCAL_LOTE]
    t0, novos = time.time(), 0
    for i in range(0, len(faltam), 40):
        if time.time() - t0 > LOCAL_TEMPO:
            break
        lote = faltam[i:i + 40]
        urls = [CONTEXTO.format(c=x) for x in lote]
        buscar_varios(s, urls, n=8, timeout=30)
        for x, u in zip(lote, urls):
            if u not in _RESP:
                continue          # a INLOG não respondeu: tenta de novo na próxima execução
            j = _RESP.pop(u)
            try:
                j = json.loads(j) if isinstance(j, str) else j
                la, lo = float(j["Latitude"]), float(j["Longitude"])
                if abs(la) > 90:
                    la, lo = la / 1e6, lo / 1e6
                if not la or not lo:
                    raise ValueError
            except Exception:
                loc[str(x)] = [None, None, ""]   # alarme sem posição: não consulta de novo
                continue
            cv = cidade_veic(ids[str(x)][4])
            nome = nome_do_local(cv, la, lo)
            if not nome:   # longe da cidade do caminhão: tenta a cidade onde o alarme aconteceu
                outra = cidade_do_ponto(la, lo, cv)
                nome = nome_do_local(outra, la, lo) if outra else ""
            loc[str(x)] = [round(la, 5), round(lo, 5), nome]
            novos += 1
    os.makedirs(CACHE, exist_ok=True)
    json.dump(loc, open(LOCAL_ARQ, "w"))
    return loc, novos


ENVIO_ARQ = "chaves_enviadas.json"   # em CACHE (nunca publicado): resumo da última carga aceita e a hora
ENVIO_SEG = 7200                     # a mesma carga é enviada de novo a cada 2 horas


def chaves_do_site():
    """Chaves de leitura que o serviço de login entrega a cada usuário, conforme as permissões dele: painel e alertas das
    cidades, os alertas dos caminhões sem cidade ("_outras") e, no formato novo, o histórico das cidades."""
    nova = senhas_site()[0]
    if not nova:
        return []
    quais = [("painel", CIDADES), ("alertas", list(CIDADES) + ["_outras"])] + ([("hist", CIDADES)] if forte(nova) else [])
    return [{"cidade": c, "funcao": f, "senha": chave_leitura(f, c, nova)} for f, slugs in quais for c in slugs]


def ultimo_envio():
    """Registro da última carga aceita nesta execução: {"h": resumo, "t": hora, "ca": cidades com chave anterior no banco}."""
    try:
        u = json.load(open(os.path.join(CACHE, ENVIO_ARQ)))
        return {"h": u["h"], "t": float(u["t"]), "ca": u.get("ca")}
    except Exception:   # primeira vez, ou registro que não dá para ler
        return {"h": "", "t": 0, "ca": None}


def enviar_chaves(prontas=()):
    """Envia as chaves de leitura à função "coletor" do serviço de login. Só envia de novo se algo mudou, depois de
    ENVIO_SEG ou enquanto houver cidade pronta (a chave anterior dela já pode sair) que o banco não confirmou. Devolve se o
    banco tem as chaves de agora. O log é público: em erro sai só o tipo do erro ou o código da resposta."""
    url, token = (os.environ.get("SUPABASE_URL") or "").strip().rstrip("/"), (os.environ.get("TOKEN_COLETOR") or "").strip()
    chaves = chaves_do_site() if url and token else []
    if not chaves:
        return False
    carga = {"chaves": chaves}
    planilha = {"url": os.environ.get("ALERTAS_URL") or "", "chave": os.environ.get("ALERTAS_CHAVE") or ""}
    if all(planilha.values()):
        carga["tratativas"] = planilha
    resumo, ult = hashlib.sha256(json.dumps(carga, sort_keys=True).encode()).hexdigest(), ultimo_envio()
    if ult["h"] == resumo and time.time() - ult["t"] < ENVIO_SEG and not prontas:
        return True
    if forte(senhas_site()[0]):
        carga["prontas"] = list(prontas)
    j = None
    try:
        r = requests.post(url + "/functions/v1/coletor", json=carga, headers={"x-coletor-token": token}, timeout=10, allow_redirects=False)
        j = r.json() if r.status_code == 200 else None
        erro = None if isinstance(j, dict) and j.get("ok") is True else r.status_code
    except Exception as e:
        erro = type(e).__name__
    if erro:
        print("ERRO no envio das chaves (%s)" % erro)
        return False
    reg = {"h": resumo, "t": time.time()}
    if isinstance(j.get("com_anterior"), list):
        reg["ca"] = [x for x in list(CIDADES) + ["_outras"] if x in j["com_anterior"]]
    gravar_json(reg, os.path.join(CACHE, ENVIO_ARQ))
    return True


# ---------------------------------------------------------------- com que senha a rodada grava
class SemDecisao(RuntimeError):
    """O processo de fundo não pode gravar agora: a coleta ainda não decidiu a senha, ou a decisão mudou. Não é falha do dia."""


def ler_decisao():
    """Decisão guardada em CACHE (nunca publicada), que diz só qual secret vale: "nova" (SENHA_SITE), "antiga" ou None."""
    try:
        s = json.load(open(os.path.join(CACHE, "decisao.json"))).get("s")
    except Exception:
        return None
    return s if s in ("nova", "antiga") else None


def conferir_decisao():
    """Processo de fundo, logo antes de cada gravação: só grava se a decisão da coleta é a mesma do começo dele."""
    if not _RODADA.get("s") or ler_decisao() != _RODADA["s"]:
        raise SemDecisao("a decisão da senha mudou")


def publicado(caminho, esperas=(0, 2, 5), timeout=30):
    """(situação, conteúdo) de um arquivo do ramo dados. "veio": resposta 200 com JSON válido; "não existe": 404 em todas as
    tentativas (logo depois de publicar o GitHub pode responder 404 por instantes); "falhou": rede ou outra resposta."""
    repo, sem = os.environ.get("GITHUB_REPOSITORY", "torrelimpagyn/trindade-coleta"), 0
    for espera in esperas:
        if espera:
            time.sleep(espera)
        try:
            r = requests.get("https://raw.githubusercontent.com/%s/dados/%s?t=%d" % (repo, caminho, time.time() * 1000), timeout=timeout)
            if r.status_code == 200:
                return "veio", r.json()
            sem += r.status_code == 404
        except Exception:
            pass
    return ("não existe" if sem == len(esperas) else "falhou"), None


def abre_com(e, *senhas):
    try:
        decifrar(e, senhas)
        return True
    except Exception:
        return False


def combinar_chaves():
    """Antes de qualquer gravação, decide com que senha a rodada grava, pelo que está publicado: ninguém pode ficar com uma
    chave que não abre o que está no ar. Na troca, a senha nova só vale depois que o serviço de login confirma as chaves
    dela. Com SENHA_SITE_ANTIGA, roda em toda rodada; sem ela, uma vez por execução. Se não dá para decidir, para aqui,
    sem gravar nem publicar."""
    nova, antiga = senhas_site()
    if not nova:
        falha("cadastre o secret SENHA_SITE")
    antes = ler_decisao()
    _RODADA["s"] = antes or "nova"
    if antes and not antiga:
        enviar()
        return
    with ThreadPoolExecutor(6) as ex:
        dados = dict(zip(CIDADES, ex.map(lambda c: publicado(CIDADES[c].get("raiz", "c/%s/" % c) + "dados.enc.json"), CIDADES)))
    vieram = {c: e for c, (st, e) in dados.items() if st == "veio"}
    foram = sum(st == "falhou" for st, _ in dados.values())
    com = lambda m: sum(abre_com(e, chave_leitura("painel", c, m), m) for c, e in vieram.items()) if m else 0
    com_nova = com(nova)
    com_antiga = 0 if com_nova else com(antiga)
    enviou = None
    if com_nova:   # troca já feita, ou dia normal
        s = "nova"
    elif com_antiga > foram:   # começo da troca (ou da volta). Com quase tudo fora do ar, não dá para dizer isso
        if forte(nova):
            enviou = enviar()
            s = "nova" if enviou or antes == "nova" else "antiga"   # depois de gravar com ela, a execução não volta
        elif forte(antiga):
            s = "nova"
        else:
            print("ERRO: senha do site fora do formato")
            s = "antiga"
    elif vieram and not com_antiga and (not foram or not antes):
        falha("nenhuma das senhas abre o que está publicado")
    elif antes:
        s = antes
    else:
        falha("o que está publicado não respondeu agora; a próxima rodada tenta de novo")
    gravar_json({"s": s}, os.path.join(CACHE, "decisao.json"))
    _RODADA["s"] = s
    if s == "nova" and enviou is None:
        try:
            prontas = cidades_prontas([c for c, e in vieram.items() if abre_com(e, chave_leitura("painel", c, nova))])
        except Exception as e:
            print("cidades prontas: falhou (%s)" % type(e).__name__)
            prontas = []
        enviar(prontas)


def enviar(prontas=()):
    """O envio nunca derruba a coleta. Sem o serviço de login cadastrado não há quem confirme: na troca, o log avisa."""
    try:
        ok = enviar_chaves(prontas)
        if not ok and forte(senhas_site()[0]) and not (os.environ.get("SUPABASE_URL") and os.environ.get("TOKEN_COLETOR")):
            print("ERRO no envio das chaves (serviço de login não cadastrado)")
        return ok
    except Exception as e:
        print("ERRO no envio das chaves (%s)" % type(e).__name__)
        return False


def cidades_prontas(painel):
    """Cidades em que a chave anterior já pode sair do banco: tudo o que está publicado abre com a atual, e todos os dias
    foram conferidos nesta execução. painel: cidades cujo dados.enc.json publicado já abre com ela."""
    nova, antiga = senhas_site()
    feitos, out = ler_conferidos(), []
    ok = lambda slug, d, v: isinstance(v, dict) and (v.get("kx") or v.get("k") == CRIPTO_HIST and feitos.get(slug + "/" + d) == "nova")

    def abre(slug, arq, funcao="painel"):
        st, e = publicado("c/%s/%s.enc.json" % (slug, arq), (0,))
        if st == "não existe" and funcao != "alertas":   # cidade sem esse arquivo; se há cópia nesta máquina, falta publicar
            return not os.path.exists(os.path.join(AQUI, "..", "docs", "c", slug, arq + ".enc.json"))
        return st == "veio" and abre_com(e, chave_leitura(funcao, slug, nova))
    for slug in (ultimo_envio()["ca"] or []) if antiga and forte(nova) else []:
        if slug != "_outras":
            usar_cidade(slug)
            arq = os.path.join(HIST, "index.json")
            if slug not in painel or not os.path.exists(arq) or not all(ok(slug, d, v) for d, v in json.load(open(arq))["dias"].items() if com_dados(v)):
                continue
            st, idx = publicado(CID.get("raiz", "c/%s/" % slug) + "hist/index.json", (0,))
            if st != "veio" or not all(ok(slug, d, v) for d, v in idx["dias"].items() if com_dados(v)) or not (abre(slug, "ruas") and abre(slug, "conclusao", "hist")):
                continue
        if abre(slug, "alertas", "alertas"):
            out.append(slug)
    return out


def regravar_bases():
    """Troca da senha: as datas das ruas e a base da conclusão passam para a chave atual já nesta rodada, também na cidade
    que falhou hoje. O que não abre agora fica como está."""
    if not senhas_site()[1]:
        return
    for slug in CIDADES:
        usar_cidade(slug)
        base_conclusao()   # lida, já fica gravada com a chave atual
        try:
            st, e = ("veio", json.load(open(arq_ruas()))) if os.path.exists(arq_ruas()) else publicado("c/%s/ruas.enc.json" % slug, (0,))
            if st == "veio":
                raw, i = decifrar(e, senhas_abrir())
                if i:
                    criptografar(raw, arq_ruas(), True)
        except Exception as ex:
            print("datas das ruas: falhou (%s)" % type(ex).__name__)


def alertas(s):
    """Arquivo dos alertas pendentes das últimas ALERTAS_HORAS horas para o painel de alertas (criptografado como os
    dados). Sem o nome do motorista. O alarme de ontem muda pouco: é consultado de novo a cada 30 minutos. Cada alarme
    leva o local onde foi gerado (latitude, longitude e a rua e o bairro da consulta de endereços da cidade)."""
    arq = os.path.join(CACHE, "alarmes_ontem.json")
    hoje = dt.datetime.now(TZ).date().isoformat()
    try:
        c = json.load(open(arq))
        ontem = c["itens"] if c.get("dia") == hoje and time.time() - c["t"] < 1800 else None
    except Exception:
        ontem = None
    if ontem is None:
        ontem = buscar_alarmes(s, "ONTEM")
        os.makedirs(CACHE, exist_ok=True)
        json.dump({"dia": hoje, "t": time.time(), "itens": ontem}, open(arq, "w"))
    consulta = int(time.time() * 1000)
    de_hoje = buscar_alarmes(s, "HOJE")
    itens = de_hoje + ontem
    limite = (time.time() - ALERTAS_HORAS * 3600) * 1000
    cid = cidade_dos_caminhoes()
    tipos, veics, A, vistos = {}, {}, [], set()
    for x in itens:
        m = re.search(r"-?\d+", str(x.get("DataHoraAlarme") or ""))
        if not m or not x.get("IdAlarme") or x["IdAlarme"] in vistos:
            continue
        ident, placa = (x.get("IdentificadorVeiculo") or "").strip(), (x.get("Placa") or "").strip()
        ms = hora_do_alarme(int(m.group(0)), cid(ident, placa))
        if ms < limite:
            continue
        vistos.add(x["IdAlarme"])
        tp = (x.get("DescricaoAlarme") or "").strip() or "Alarme"
        kv = (ident, placa)
        if kv not in veics:
            veics[kv] = len(veics)
        A.append([x["IdAlarme"], ms, tipos.setdefault(tp, len(tipos)), 1 if x.get("Criticidade") == "CRITICO" else 0, veics[kv],
                  (x.get("ExcessoCometido") or "").strip()])
    A.sort(key=lambda a: a[1])
    try:
        cheg = chegada_dos_alarmes(A, {x.get("IdAlarme") for x in de_hoje}, int(time.time() * 1000), consulta)
    except Exception as e:   # sem a chegada, os alertas saem do mesmo jeito
        print("alertas: hora da chegada falhou (%s)" % type(e).__name__)
        cheg = {}
    vl = [[i, p, cid(i, p)] for i, p in veics]
    try:
        loc, novos = localizar_alarmes(s, A, lambda k: vl[k][2])
    except Exception as e:   # sem o local, os alertas saem do mesmo jeito
        tb = e.__traceback__
        while tb.tb_next:
            tb = tb.tb_next
        print("alertas: local dos alarmes falhou (%s, linha %d)" % (type(e).__name__, tb.tb_lineno))
        loc, novos = {}, 0
    nomes = {}
    for a in A:
        p = loc.get(str(a[0]))
        if p and p[0] is not None:
            a += [p[0], p[1], nomes.setdefault(p[2], len(nomes)) if p[2] else -1]
        elif p:
            a += [None, None, -1]   # a INLOG não tem a posição deste alarme
    planilha = _RODADA.get("s") != "antiga"   # rodada que ainda grava com a senha de antes: sem o endereço e a chave da planilha
    dados = {"at": dt.datetime.now(TZ).strftime("%H:%M"), "t": int(time.time() * 1000), "horas": ALERTAS_HORAS,
             "url": planilha and os.environ.get("ALERTAS_URL") or "", "chave": planilha and os.environ.get("ALERTAS_CHAVE") or "",
             "tipos": list(tipos), "veic": vl, "A": A, "locais": list(nomes),
             "E": [max(0, cheg.get(a[0], a[1]) - a[1]) // 1000 for a in A]}   # segundos entre o alarme e a chegada dele à INLOG
    marca = os.path.join(CACHE, SEM_GERAL)
    if forte(senha_rodada()):   # ninguém entra com ela: só os arquivos por cidade
        gravar_json({}, marca)
        if os.path.exists(ALERTAS_ARQ):
            os.remove(ALERTAS_ARQ)
    else:
        criptografar(json.dumps(dados, separators=(",", ":"), ensure_ascii=False).encode(), ALERTAS_ARQ, True, senha=senha_rodada())
        if os.path.exists(marca):
            os.remove(marca)
    gravar_alertas_por_cidade(dados, A, vl, nomes)
    print("alertas: %d nas últimas %d h · %d com local (%d localizados agora)" % (len(A), ALERTAS_HORAS, sum(1 for a in A if len(a) > 6 and a[6] is not None), novos))


def gravar_alertas_por_cidade(dados, A, vl, nomes, pasta=None):
    """Logins: os alertas de cada cidade no arquivo dela, com a chave própria dos alertas ("_outras": caminhão sem
    cidade). O endereço e a chave da planilha das tratativas não vão nestes arquivos."""
    pasta = pasta or os.path.join(AQUI, "..", "docs", "c")
    for slug in list(CIDADES) + ["_outras"]:
        alvo = "" if slug == "_outras" else slug
        mv, ml, Ac, Ec = {}, {}, [], []
        for a, e in zip(A, dados.get("E") or [0] * len(A)):
            if vl[a[4]][2] != alvo:
                continue
            b_ = list(a)
            b_[4] = mv.setdefault(a[4], len(mv))
            if len(b_) > 8 and b_[8] >= 0:
                b_[8] = ml.setdefault(b_[8], len(ml))
            Ac.append(b_)
            Ec.append(e)
        nl = list(nomes)
        dc = dict(dados, veic=[vl[k] for k in mv], A=Ac, E=Ec, locais=[nl[k] for k in ml], url="", chave="")
        criptografar(json.dumps(dc, separators=(",", ":"), ensure_ascii=False).encode(),
                     os.path.join(pasta, slug, "alertas.enc.json"), True, senha=chave_leitura("alertas", slug, senha_rodada()))


MANUAL_ARQ = os.path.join(AQUI, "refazer_manual.json")   # pedidos da Torre de Controle para refazer dias (cidade e período)


def pedidos_manuais(dia):
    """Pedidos para refazer dias já fechados (dados atualizados na INLOG antes da conferência automática perceber):
    [{"id": "...", "cidade": "anapolis", "de": "AAAA-MM-DD", "ate": "AAAA-MM-DD"}]. Cada pedido é atendido uma vez:
    os dias do período ficam marcados e o processo de fundo refaz, do mais novo para o mais antigo."""
    try:
        pedidos = json.load(open(MANUAL_ARQ, encoding="utf-8"))
    except Exception:
        return
    for p in pedidos if isinstance(pedidos, list) else []:
        slug, pid = p.get("cidade"), str(p.get("id") or "")
        if slug not in CIDADES or not pid:
            continue
        usar_cidade(slug)
        try:
            idx = indice_hist()
        except RuntimeError:   # o pedido desta cidade fica para a próxima execução
            continue
        if pid in (idx.get("manual") or []):
            continue
        ontem = (dt.date.fromisoformat(dia) - dt.timedelta(days=1)).isoformat()
        n = 0
        for d, v in idx["dias"].items():
            if (p.get("de") or "") <= d <= min(p.get("ate") or ontem, ontem) and situacao(v) in ("final", "vazio") and isinstance(v, dict):
                v["rf"], v["tv"] = 1, 0
                n += 1
        idx["manual"] = sorted(set(idx.get("manual") or []) | {pid})
        salvar_indice(idx, dia)
        print("pedido para refazer dias (%s): %d dias marcados · 0 falhas" % (CID["nome"], n))


# ---------------------------------------------------------------- releitura dos dias já fechados
ACORDAR = os.path.join(CACHE, "acordar_fundo.json")   # avisa o processo de fundo que há dias marcados para refazer
CONFERE_SEG = 1800                                     # dias fechados (8 a 60 dias atrás): todos conferidos na INLOG a cada 30 min
CONFERE_MARCA = os.path.join(CACHE, "conferencia.json")


def acordar_fundo():
    try:
        gravar_json({"t": time.time()}, ACORDAR)
    except Exception:
        pass


def conferir_tudo(s, dia, rf):
    """A cada CONFERE_SEG (processo de fundo): confere na INLOG o percentual de todos os dias fechados entre 8 e
    CONFERE_DIAS dias atrás; os mudados ficam marcados para refazer (os 7 mais novos, a coleta confere a cada 5 min)."""
    try:
        ult = json.load(open(CONFERE_MARCA)).get("t", 0)
    except Exception:
        ult = 0
    if time.time() - ult < CONFERE_SEG:
        return 0
    gravar_json({"t": time.time()}, CONFERE_MARCA)   # marca antes: se falhar, tenta de novo na próxima janela
    n = conferir_fechados(s, dia, rf, todos=True)
    rf["conf"] = {"t": int(time.time()), "n": n}
    return n


def dormir(seg):
    """Processo de fundo sem nada para refazer: dorme até seg segundos, ou até a coleta avisar que marcou dias."""
    fim = time.time() + seg
    while time.time() < fim:
        if os.path.exists(ACORDAR):
            try:
                os.remove(ACORDAR)
            except OSError:
                pass
            return
        time.sleep(15)


def main():
    global GPSX
    agora = dt.datetime.now(TZ)
    dia = (agora - dt.timedelta(hours=4)).date().isoformat()   # até 04h ainda conta o dia anterior (turno da noite)
    combinar_chaves()   # antes de qualquer gravação: com que senha esta rodada grava
    t_login = time.time()
    s = entrar()
    ET, te = {"chaves": t_login - _T0, "login": time.time() - t_login}, time.time()   # duração de cada etapa (só o total vai para o log)
    def etapa(nome):
        nonlocal te
        ET[nome] = ET.get(nome, 0) + time.time() - te
        te = time.time()
    arq_gps = os.path.join(CACHE, "gpsx.json")
    try:
        GPSX = {k: v for k, v in json.load(open(arq_gps)).items() if k.split("|")[1] >= (dt.date.fromisoformat(dia) - dt.timedelta(days=1)).isoformat()}
    except Exception:
        GPSX = {}
    for slug in CIDADES:   # 1) o dia de hoje de todas as cidades
        usar_cidade(slug)
        print("=" * 20, CID["nome"], "=" * 20)
        try:
            hoje_cidade(s, dia, agora)
        except (SystemExit, Exception) as e:   # uma cidade com problema não derruba as outras
            print("cidade", CID["nome"], "falhou:", e)
    etapa("hoje")
    try:
        trazer_dias_antigos(dia)
    except Exception as e:
        print("dias antigos de volta ao histórico: falhou (%s)" % type(e).__name__)
    try:
        pedidos_manuais(dia)
    except Exception as e:
        print("pedido para refazer dias: falhou (%s)" % type(e).__name__)
    os.makedirs(CACHE, exist_ok=True)
    json.dump(GPSX, open(arq_gps, "w"))
    try:
        regravar_bases()
    except Exception as e:
        print("bases das ruas e da conclusão: falhou (%s)" % type(e).__name__)
    t_senha = time.time()
    try:
        recriptografar(ORCAMENTO - RECRIPTO_FOLGA)
    except Exception as e:
        print("troca de senha do histórico falhou (%s)" % type(e).__name__)
    ate = ORCAMENTO + min(time.time() - t_senha, RECRIPTO_FOLGA)   # a regravação não gasta o tempo dos dias anteriores
    etapa("senha")
    try:
        atualizar_pesos(s, dia)
    except Exception as e:   # o peso nunca derruba a coleta
        print("pesos da balança: falhou (%s)" % type(e).__name__)
    etapa("pesos")
    try:
        refazer_medias(dia)
    except Exception as e:
        print("médias do calendário: falhou (%s)" % type(e).__name__)
    etapa("médias")
    try:
        atualizar_conclusao(dia)
    except Exception as e:
        print("horário de conclusão das rotas: falhou (%s)" % type(e).__name__)
    etapa("conclusão")
    # 2) dias anteriores: fecha o de ontem e completa o histórico aos poucos, em rodízio, enquanto houver tempo
    feitos, ontem = {slug: 0 for slug in CIDADES}, (dt.date.fromisoformat(dia) - dt.timedelta(days=1)).isoformat()
    ordem = list(CIDADES)
    k = int(time.time() // 300) % len(ordem)   # cada coleta começa por uma cidade: a que está falhando não gasta sempre o tempo das outras
    ordem = ordem[k:] + ordem[:k]
    andou = True
    while andou and time.time() - _T0 < ate:
        andou = False
        for slug in ordem:
            if time.time() - _T0 >= ate:
                break
            usar_cidade(slug)
            try:
                idx = indice_hist()
            except Exception:   # índice publicado fora do ar agora: a cidade fica para a próxima execução
                continue
            d = proximo_dia_antigo(idx, dia, feitos[slug])
            if not d:
                continue
            andou = True
            feitos[slug] += 1
            ant = idx["dias"].get(d)
            tinha = isinstance(ant, dict) and ant.get("s") in ("final", "parcial")   # o dia já tem dados guardados
            try:
                print("histórico do dia", d, "·", CID["nome"])
                fora, t0 = _CONS["f"], time.time()
                dd, _ = montar(s, d, cad_cidade(), "final")
                sem = not any(x["sit"] != "AGUARDANDO" or x["pct"] for x in dd["S"])
                sumiu = sum(bool(x.get("fp")) for x in dd["S"]) < (ant.get("nf") or 0) if tinha else False   # setor fora da programação que o dia já tinha
                if tinha and _CONS["f"] > fora and (sem or sumiu or situacao(ant) == "final"):   # a rota ou o GPS de algum setor ficou sem resposta: não dá para dizer que o dia não teve coleta, e o já fechado está mais completo
                    ant["tg"] = int(time.time() + max(0, 10 * (time.time() - t0) - 1800))   # tentativa demorada (consultas presas): a próxima só depois de dez vezes esse tempo
                    raise RuntimeError("a INLOG não respondeu todas as consultas do dia")
                if sem and tem_coleta(ant) and encolheu([], d, ant, dd.get("sg") or ()):
                    # ainda aberto, com a grade sem percentual e igual à da última coleta: não é falha, a regra do fechamento é que não aceitou a coleta
                    lin = linhas_grade(d)
                    if ant["s"] == "final" or not lin or any(x.get("PorcentagemRound") for x in lin) or assin_pct(lin) != ant.get("ps"):
                        raise RuntimeError("a INLOG devolveu vazio um dia que já tem dados")
                with trava_indice():
                    guardar_dia(dd, "final", idx)
                    salvar_indice(idx, dia)
                continue
            except (SystemExit, Exception) as e:   # INLOG sem dados desse dia
                t = (ant.get("t", 0) if isinstance(ant, dict) else 0) + 1
                print("dia", d, "falhou (%d):" % t, e)
                if tinha:   # o que já foi coletado continua valendo; uma tentativa por coleta, para não insistir com a INLOG fora do ar
                    feitos[slug] = NOVOS_POR_VEZ
                    if d < ontem:   # ontem é tentado o dia todo; os de antes, na terceira falha, fecham com o que têm (e são refeitos se o percentual mudar na INLOG)
                        ant["t"] = t
                        if t >= 3:
                            ant["s"] = "final" if tem_coleta(ant) else "vazio"
                            desistir(ant)
                            ant.pop("t")
                            ant.pop("tg", None)
                else:
                    idx["dias"][d] = {"s": "vazio", "v": versao(), "e": str(e)[:120], "re": 1} if t >= 3 else {"s": "erro", "t": t, "re": 1}
            salvar_indice(idx, dia)
    etapa("histórico")
    try:
        conferir_regravacao()
    except Exception as e:
        print("conferência da troca de senha falhou (%s)" % type(e).__name__)
    etapa("conferência")
    try:
        alertas(s)   # por último: o arquivo sai com os alertas mais novos
    except Exception as e:   # os alertas nunca derrubam a coleta
        print("alertas: falhou (%s)" % type(e).__name__)
    etapa("alertas")
    try:
        rf = json.load(open(REFAZ_ARQ))
        fundo = " · histórico antigo: %d dias refeitos, faltam %d, %d falhas · apontamentos: %d dias, faltam %d" % (
            rf.get("feitos", 0), rf.get("faltam", 0), rf.get("falhas", 0), rf.get("compl", 0), rf.get("fcompl", 0)) + (
            " · dias fechados relidos na INLOG às %s: %d com percentual alterado" % (
                dt.datetime.fromtimestamp(rf["conf"]["t"], TZ).strftime("%H:%M"), rf["conf"]["n"]) if rf.get("conf") else "")
    except Exception:
        fundo = ""
    print("tempo total: %.0f s" % (time.time() - _T0), "· setores com apoio pelo GPS: %d · com rastreio completo do caminhão: %d" % tuple(APOIOS),
          "· turno pelo nome do setor: %d" % TURNOS_NOME[0], "· etapas (s): " + ", ".join("%s %.0f" % kv for kv in ET.items()),
          "· consultas à INLOG: %d (apontamentos %d)" % (_CONS["n"], _CONS["ap"])
 + fundo)


# ---------------------------------------------------------------- processo de fundo: refaz o histórico antigo
REFAZ_ARQ = os.path.join(CACHE, "refazer.json")   # progresso (só totais), lido pela coleta para o log
REFAZ_SEG = 1200          # cada execução do processo de fundo dura até 20 min (depois entra de novo, com o coletor mais novo)
CF_V = 1                  # regra do percentual com que o dia foi montado (cf no índice). 1: checagem com o rastreio (DUPLA_DESDE); quem não tem é refeito
REFAZ_RECENTES = 7        # os últimos dias ficam com a coleta (REFAZ_DIAS): o fundo não mexe neles
COLETANDO = os.path.join(CACHE, "coletando.json")   # existe enquanto a coleta de 5 em 5 min está rodando


def esperar_coleta(fim):
    """O processo de fundo não disputa a INLOG com a coleta: enquanto ela roda, ele espera (os dados ao vivo vêm antes)."""
    while time.time() < fim:
        try:
            if time.time() - json.load(open(COLETANDO)).get("t", 0) > 900:   # marca velha (coleta que caiu sem apagar)
                return
        except Exception:
            return
        time.sleep(5)


def precisa_refazer(v):
    return isinstance(v, dict) and v.get("s") in ("final", "vazio", "parcial", "erro") and v.get("v", 0) < versao() \
        and not (na_hora_da_cidade(v.get("v")) and not pode_refazer(v)) and not (v.get("s") == "erro" and v.get("t", 0) >= 5)


def pode_refazer(v):
    """O processo de fundo desiste do dia na quinta falha (tf = hora). Antes de 6 horas o dia não é marcado de novo: a INLOG
    pode recusar para sempre uma consulta dele, e cada tentativa é um login e o dia inteiro consultado."""
    return time.time() - (v.get("tf") or 0) > 6 * 3600


def na_regra(v):
    """Dia montado com a regra nova do percentual, em que cada coleta conta no dia dela."""
    return (v.get("cf") or 0) >= CF_V and not v.get("cx")


def regra_antiga(v):
    return isinstance(v, dict) and v.get("s") in ("final", "vazio") and (v.get("cf") or 0) < CF_V and pode_refazer(v)


def dias_refazer(idx, dia):
    """Dias da cidade para o processo de fundo refazer: primeiro os marcados (rota editada ou percentual mudado na INLOG
    depois do fechamento), do mais novo para o mais antigo, a partir de anteontem; depois os de versão anterior, do mais
    antigo para o mais novo, sem os últimos REFAZ_RECENTES (esses ficam com a coleta); por fim, os montados antes da regra
    atual do percentual (CF_V), do mais novo para o mais antigo."""
    ate = (dt.date.fromisoformat(dia) - dt.timedelta(days=REFAZ_RECENTES)).isoformat()
    ontem = (dt.date.fromisoformat(dia) - dt.timedelta(days=1)).isoformat()
    marc = [d for d in sorted(idx["dias"], reverse=True) if d <= ontem and isinstance(idx["dias"][d], dict) and idx["dias"][d].get("rf")
            and idx["dias"][d].get("s") in ("final", "vazio")]   # ontem só depois de fechado pela coleta
    marc += [d for d in sorted(idx["dias"]) if d < ate and d not in marc and precisa_refazer(idx["dias"][d])]
    return marc + [d for d in sorted(idx["dias"], reverse=True) if DUPLA_DESDE <= d <= ontem and d not in marc and regra_antiga(idx["dias"][d])]


def encolheu(novos, d, ant, sg=()):
    """O dia refeito perdeu mais da metade dos setores, ou dos que tinham rastreio, em relação ao guardado: a INLOG não mandou tudo
    o que tinha, e fica o guardado. Os setores que passaram para o dia seguinte (sg) não contam como perda; um dia que só tinha
    esses pode ficar vazio."""
    if not novos and not sg:
        return True
    conta = lambda S: (len(S), sum(bool(x.get("gps") or x.get("pgps")) for x in S))
    try:
        antes = conta([x for x in abrir_dia(d, baixar_dia(d))["S"] if (x["sit"] != "AGUARDANDO" or x["pct"]) and x["s"] not in sg])
    except Exception as e:
        if isinstance(e, requests.RequestException) and not isinstance(e, ValueError) and getattr(e.response, "status_code", None) != 404:
            raise   # não deu para comparar agora: tenta de novo depois
        antes = ((ant.get("n") or 0) + (ant.get("nf") or 0) - len(sg), 0)   # o arquivo não existe ou não abre: só a quantidade
    if not novos:
        return antes[0] > 0
    return any(2 * a < b for a, b in zip(conta(novos), antes))


def dias_complemento(idx, dia):
    """Dias fechados da versão atual ainda sem os apontamentos (fim do setor, chegada à garagem), do mais novo ao mais
    antigo. Os de versão anterior ganham os apontamentos quando forem refeitos."""
    ontem = (dt.date.fromisoformat(dia) - dt.timedelta(days=1)).isoformat()
    return [d for d in sorted(idx["dias"], reverse=True) if d <= ontem and isinstance(idx["dias"][d], dict)
            and idx["dias"][d].get("s") == "final" and (idx["dias"][d].get("ap") or 0) < AP_V and idx["dias"][d].get("v", 0) >= VERSAO_HIST and not na_hora_da_cidade(idx["dias"][d].get("v"))
            and idx["dias"][d].get("ta", 0) < 3]


def complementar_apontamentos(s, d, dia):
    """Põe o fim do setor e a chegada à garagem (apontamentos da INLOG) num dia já fechado, sem remontar o resto."""
    g = pegar_json(s, GRID.format(d=d))
    linhas = [x for x in ((g or {}).get("Data") or {}).get("Data") or [] if da_cidade(x.get("MacroSetor"), x.get("Setor"))]
    if not linhas:
        raise RuntimeError("a INLOG não devolveu o dia")   # os horários guardados ficam
    v = indice_hist()["dias"].get(d)
    if isinstance(v, dict) and na_regra(v):
        viz = [pegar_json(s, GRID.format(d=(dt.date.fromisoformat(d) + dt.timedelta(days=k)).isoformat()))["Data"]["Data"] or [] for k in (-1, 1)]
        linhas = linhas_da_coleta(d, viz[0], linhas, viz[1])
    apt = apontamentos(s, linhas, True, estrito=True)
    e = baixar_dia(d)
    with trava_indice():
        dados = abrir_dia(d, e)
        if not apt and any(x.get(k) for x in dados.get("S") or [] for k in APONTA.values()):
            raise RuntimeError("a INLOG não devolveu os apontamentos do dia")
        for x in dados.get("S") or []:
            for k in APONTA.values():
                x.pop(k, None)
            x.update(apt.get(x.get("s")) or {})
        dados["ap"] = AP_V
        criptografar(json.dumps(dados, separators=(",", ":")).encode(), os.path.join(HIST, d + ".enc.json"), True, funcao="hist")
        idx = indice_hist()
        if isinstance(idx["dias"].get(d), dict):
            idx["dias"][d]["ap"] = AP_V
            marcar_chave(idx["dias"][d])
            salvar_indice(idx, dia, meus={d})


CONFERE_DIAS = 60    # dias fechados conferidos pelo processo de fundo (percentual mudado na INLOG); os 7 mais novos, a coleta confere
CONFERE_LOTE = 10    # datas conferidas por execução do processo de fundo (uma grade por data serve para todas as cidades)


def conferir_fechados(s, dia, rf, todos=False):
    """Confere, aos poucos e em rodízio, se o percentual da INLOG mudou nos dias fechados entre 8 e CONFERE_DIAS dias
    atrás (só consultas). Dia mudado fica marcado para o processo de fundo refazer. todos=True: confere todos de uma vez
    (botão Atualizar do site)."""
    datas = [(dt.date.fromisoformat(dia) - dt.timedelta(days=k)).isoformat() for k in range(REFAZ_RECENTES + 1, CONFERE_DIAS + 1)]
    if todos:
        lote = datas
    else:
        ini = rf.get("cf", 0) % len(datas)
        lote = (datas[ini:] + datas[:ini])[:CONFERE_LOTE]
        rf["cf"] = (ini + CONFERE_LOTE) % len(datas)
    marcados = 0
    for i, d in enumerate(lote):
        if todos and i % 6 == 0:   # baixa as grades em paralelo, poucas por vez
            buscar_varios(s, [GRID.format(d=x) for x in lote[i:i + 6]], n=4)
        try:
            g = pegar_json(s, GRID.format(d=d))
            linhas = (g or {}).get("Data", {}).get("Data") or []
        except (SystemExit, Exception):
            continue
        for slug, idx in indices():
            v = idx["dias"].get(d)
            lin_c = [x for x in linhas if da_cidade(x.get("MacroSetor"), x.get("Setor"))]
            if situacao(v) != "final" or not isinstance(v, dict) or not lin_c:
                continue
            ps = assin_pct(lin_c)
            with trava_indice():
                if os.path.exists(os.path.join(HIST, "index.json")):   # a coleta pode ter mexido no dia agora
                    idx = indice_hist()
                    v = idx["dias"].get(d) or v
                if not v.get("ps"):
                    v["ps"] = ps
                elif v["ps"] != ps and not v.get("rf") and pode_refazer(v):
                    v["rf"], v["tv"] = 1, 0
                    marcados += 1
                else:
                    continue
                salvar_indice(idx, dia, meus={d})
        _RESP.pop(GRID.format(d=d), None)
    rf["pct"] = rf.get("pct", 0) + marcados
    return marcados


def fundo_pausado():
    """Pausa manual do processo de fundo: coletor/fundo_pausado.json {"ate": "AAAA-MM-DDTHH:MM"} (horário de Brasília)."""
    try:
        ate = json.load(open(os.path.join(AQUI, "fundo_pausado.json"))).get("ate") or ""
        return dt.datetime.now(TZ).strftime("%Y-%m-%dT%H:%M") < ate
    except Exception:
        return False


def refazer_saida():
    """Código de saída do processo de fundo, que diz ao laço quanto esperar: 0 = ainda há dias para refazer (segue já); 3 = não há
    (volta em 30 min); 1 = não há, mas o índice de alguma cidade não abriu e pode haver dias pedidos nela, ou a coleta ainda
    não decidiu com que senha gravar (volta em 5 min)."""
    return 0 if main_refazer() else 1 if _FORA else 3


def main_refazer():
    """Refaz, em segundo plano e sem pressa, os dias antigos do histórico que estão numa versão anterior (VERSAO_HIST):
    remonta cada dia na INLOG (só consultas) e grava no histórico; a coleta publica junto com os dados de cada 5 min.
    Dia que volta sem nenhum setor quando antes tinha dados não é trocado (a INLOG pode ter respondido vazio agora)."""
    if fundo_pausado():
        return 0
    _RODADA["s"] = ler_decisao()
    if not _RODADA["s"]:   # quem decide é a coleta: até lá, nem entra na INLOG
        _FORA["decisão"] = time.time()
        return 0
    agora = dt.datetime.now(TZ)
    dia = (agora - dt.timedelta(hours=4)).date().isoformat()
    fim = time.time() + REFAZ_SEG
    try:
        rf = json.load(open(REFAZ_ARQ))
    except Exception:
        rf = {}
    rf.setdefault("feitos", 0); rf.setdefault("falhas", 0)

    def faltam():
        return sum(len(dias_refazer(idx, dia)) for _, idx in indices())
    rf["faltam"] = faltam()
    gravar_json(rf, REFAZ_ARQ)
    PARALELO[0], FUNDO[0] = 3, True
    comp0 = sum(len(dias_complemento(idx, dia)) for _, idx in indices())
    rf["fcompl"] = comp0
    esperar_coleta(fim)
    s = entrar()
    try:
        if conferir_tudo(s, dia, rf):
            rf["faltam"] = faltam()
        gravar_json(rf, REFAZ_ARQ)
    except Exception as e:
        print("conferência dos dias fechados: falhou (%s)" % type(e).__name__)
    seguidas, pulados = 0, set()   # dias que falharam nesta execução ficam para a próxima
    andou, recusa = True, False   # recusa: a decisão da senha mudou, e o processo recomeça com a de agora
    while andou and not recusa and time.time() < fim and seguidas < 3 and not fundo_pausado():
        andou = False
        try:   # releitura dos dias fechados a cada 30 min, também no meio de uma execução longa
            if conferir_tudo(s, dia, rf):
                rf["faltam"] = faltam()
                gravar_json(rf, REFAZ_ARQ)
        except Exception as e:
            print("conferência dos dias fechados: falhou (%s)" % type(e).__name__)
        # dia marcado (percentual mudado, pedido da Torre) vem antes em todas as cidades; e, nos da regra antiga, nenhuma cidade passa
        # muito à frente das outras: cada execução recomeça na primeira, e as últimas ficariam esperando
        urgente, frente = set(), ""
        for slug, ix0 in indices():
            fila = [d for d in dias_refazer(ix0, dia) if (slug, d) not in pulados]
            if fila and ix0["dias"][fila[0]].get("rf"):
                urgente.add(slug)
            elif fila and not precisa_refazer(ix0["dias"][fila[0]]) and not any(c == slug for c, _ in pulados):   # a que está falhando não segura as outras
                frente = max(frente, fila[0])
        for slug, ix0 in indices():
            if time.time() >= fim or seguidas >= 3:
                break
            if urgente and slug not in urgente:
                continue
            fila = [d for d in dias_refazer(ix0, dia) if (slug, d) not in pulados]
            comp = [d for d in dias_complemento(ix0, dia) if (slug, d) not in pulados]
            marc = [d for d in fila if ix0["dias"][d].get("rf")]
            if not marc and comp:   # antes de refazer dias de versão antiga: apontamentos nos dias já atualizados
                d, andou = comp[0], True
                esperar_coleta(fim)
                if time.time() >= fim:
                    break
                try:
                    complementar_apontamentos(s, d, dia)
                    rf["compl"] = rf.get("compl", 0) + 1
                    seguidas = 0
                except SemDecisao:
                    recusa = True
                    break
                except (SystemExit, Exception) as e:
                    seguidas += 1
                    pulados.add((slug, d))
                    try:   # conta a tentativa: depois de 3 o dia fica sem os apontamentos (o resto do dia continua valendo)
                        with trava_indice():
                            idx = indice_hist()
                            if isinstance(idx["dias"].get(d), dict):
                                idx["dias"][d]["ta"] = idx["dias"][d].get("ta", 0) + 1
                                salvar_indice(idx, dia, meus={d})
                    except Exception:
                        pass
                    print("apontamentos do dia: falhou (%s)" % type(e).__name__)
                _RESP.clear()
                gravar_json(rf, REFAZ_ARQ)
                continue
            if not fila:
                continue
            if not marc and not precisa_refazer(ix0["dias"][fila[0]]) and (dt.date.fromisoformat(frente or fila[0]) - dt.date.fromisoformat(fila[0])).days > 3:
                continue
            d, andou = fila[0], True
            esperar_coleta(fim)
            if time.time() >= fim:
                break
            try:
                fora = _CONS["f"]
                dd, _ = montar(s, d, cad_cidade(), "final")
                novos = [x for x in dd["S"] if x["sit"] != "AGUARDANDO" or x["pct"]]
                menor = tem_coleta(ix0["dias"].get(d)) and encolheu(novos, d, ix0["dias"][d], dd.get("sg") or ())
                with trava_indice():
                    idx = indice_hist()
                    ant = idx["dias"].get(d)
                    if situacao(ant) in ("final", "vazio") and _CONS["f"] > fora:   # faltou a rota ou o GPS de algum setor: o dia guardado está mais completo
                        raise RuntimeError("a INLOG não respondeu todas as consultas do dia")
                    if tem_coleta(ant) and menor:   # a INLOG devolveu o dia vazio, ou bem menor, agora: fica o que já estava (tenta de novo depois)
                        pulados.add((slug, d))
                        ant["tv"] = ant.get("tv", 0) + 1
                        if ant["tv"] >= 3:
                            ant["tf"] = int(time.time())
                            rodada = ant.get("tr", 0) + 1
                            desistir(ant)   # três vezes vazio: mantém os dados antigos e não tenta mais (por 6 horas)
                            ant["tr"] = rodada
                            if rodada >= 3 and linhas_grade(d):   # três rodadas, uma a cada 6 horas: esta grade foi recusada, e o dia só volta para a fila se ela mudar de novo
                                ant["ps"], ant["tr"] = assin_pct(linhas_grade(d)), 0
                            ant.pop("rf", None)
                        salvar_indice(idx, dia, meus={d})
                        rf["falhas"] += 1
                    else:
                        guardar_dia(dd, "final", idx)
                        salvar_indice(idx, dia, meus={d})
                        rf["feitos"] += 1
                seguidas = 0
            except SemDecisao:
                recusa = True
                break
            except (SystemExit, Exception) as e:
                seguidas += 1
                rf["falhas"] += 1
                pulados.add((slug, d))
                with trava_indice():
                    idx = indice_hist()
                    ant = idx["dias"].get(d)
                    t = (ant.get("t", 0) if isinstance(ant, dict) else 0) + 1
                    if isinstance(ant, dict) and ant.get("s") in ("final", "vazio", "parcial"):
                        ant["t"] = t   # o dia antigo continua valendo; só conta a tentativa
                        if t >= 5:
                            ant["t"], ant["tf"] = 0, int(time.time())
                            desistir(ant)
                            ant.pop("rf", None)
                    else:
                        idx["dias"][d] = {"s": "erro", "t": t, "re": 1}
                    salvar_indice(idx, dia, meus={d})
                print("histórico antigo: dia falhou (%s)" % type(e).__name__)
            _RESP.clear()
            rf["faltam"] = max(0, rf["faltam"] - 1)
            gravar_json(rf, REFAZ_ARQ)
    rf["faltam"] = faltam()
    gravar_json(rf, REFAZ_ARQ)
    rf["fcompl"] = sum(len(dias_complemento(idx, dia)) for _, idx in indices())
    gravar_json(rf, REFAZ_ARQ)
    print("histórico antigo: %d dias refeitos, faltam %d, %d falhas" % (rf["feitos"], rf["faltam"], rf["falhas"]))
    return rf["faltam"] + rf["fcompl"]   # 0: nada para refazer; o laço de fundo volta em 30 min (e confere outros dias fechados)


def chave_de(senha, sal, it):
    """Chave AES da senha do site (PBKDF2-SHA256), guardada para não derivar de novo na mesma execução."""
    k = (senha, sal, it)
    if k not in _CHAVES:
        _CHAVES[k] = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=sal, iterations=it).derive(senha.encode())
    return _CHAVES[k]


_RODADA = {}   # "s": que secret vale nesta rodada ("nova" ou "antiga"), decidido em combinar_chaves()


def senhas_site():
    """(senha do site, a de antes ou ""), sem espaços nem quebras de linha nas pontas."""
    nova, antiga = [(os.environ.get(x) or "").strip() for x in ("SENHA_SITE", "SENHA_SITE_ANTIGA")]
    return nova, "" if antiga == nova else antiga


def senha_rodada():
    """A senha do site com que esta rodada grava."""
    nova, antiga = senhas_site()
    return antiga if antiga and _RODADA.get("s") == "antiga" else nova


def forte(m):
    """Senha do site aleatória, de 43 caracteres: só com ela o histórico tem chave própria."""
    return bool(re.fullmatch("[A-Za-z0-9_-]{43}", m or ""))


def chave_leitura(funcao, slug, mestra):
    """Chave de leitura de uma função (painel, alertas ou hist) numa cidade: HMAC-SHA256 da senha do site em base64. Quem tem
    login recebe do serviço de login só as chaves liberadas para ele (chaves_do_site). No formato anterior, o
    histórico usa a chave do painel."""
    if not mestra or not slug:
        return ""
    nome = slug if funcao == "painel" or funcao == "hist" and not forte(mestra) else funcao + "|" + slug
    return base64.urlsafe_b64encode(hmac.new(mestra.encode(), ("tc-cidade|" + nome).encode(), hashlib.sha256).digest()).decode().rstrip("=")


def senha_cidade(slug, mestra=None):
    """Chave do painel de uma cidade, com a senha da rodada ou com outra."""
    return chave_leitura("painel", slug, senha_rodada() if mestra is None else mestra)


def senhas_abrir(slug=None, funcao="painel"):
    """Senhas que podem abrir um arquivo da cidade. A primeira é sempre a que esta rodada usa para gravar; depois, a do painel
    (dias do histórico ainda não regravados), as mesmas com a outra senha do site e as duas senhas puras (arquivos de antes)."""
    slug, desta = slug or (CID or {}).get("slug"), senha_rodada()
    mestras = [desta] + [x for x in senhas_site() if x and x != desta]
    funcoes = (funcao, "painel") if funcao == "hist" else (funcao,)
    return list(dict.fromkeys(x for x in [chave_leitura(f, slug, m) for m in mestras for f in funcoes] + mestras if x))


def decifrar(e, senhas):
    """Abre um .enc.json com a primeira senha que servir: devolve (conteúdo, posição da senha na lista)."""
    b = lambda v: base64.b64decode(v)
    it = min(max(int(e.get("it") or 200000), 100000), 5000000)
    for i, s in enumerate(senhas):
        if not s:
            continue
        try:
            raw = AESGCM(chave_de(s, b(e["sal"]), it)).decrypt(b(e["iv"]), b(e["dados"]), None)
        except Exception:   # senha não confere
            continue
        return (gzip.decompress(raw) if e.get("z") else raw), i
    raise ValueError("nenhuma senha abre o arquivo")


def com_dados(v):
    """O dia tem arquivo no histórico."""
    return situacao(v) in ("final", "parcial")


def ler_conferidos():
    """cache/recripto.json, só desta execução: {"cidade/dia": secret com que o arquivo foi conferido, "x" se nenhuma chave abriu
    ou "f" se ele não veio: na rodada seguinte, esse fica para o fim da fila}."""
    try:
        f = json.load(open(os.path.join(CACHE, "recripto.json")))
        return f if isinstance(f, dict) else {}
    except Exception:
        return {}


def ja_contado(slug, d, v, feitos):
    """Nenhuma chave abriu o dia nesta execução, e ele não foi refeito depois: só a próxima tenta de novo."""
    return bool(v.get("kf")) and feitos.get(slug + "/" + d) == "x"


_RECR = {"r": 0, "ok": 0, "f": 0}   # dias regravados, já certos e com falha nesta rodada


def regravar_dia(slug, d, idx, feitos, conferir=False):
    """Abre um dia do histórico e, se ele não está com a chave atual, grava de novo com ela. conferir: dia que o índice já dá
    como pronto; vale o arquivo publicado, e o que for regravado só conta depois de publicado."""
    nome, hoje, secret = slug + "/" + d, dt.datetime.now(TZ).date().isoformat(), _RODADA.get("s") or "nova"
    local = os.path.join(HIST, d + ".enc.json")
    st, e = "", None
    if conferir or not os.path.exists(local):
        st, e = publicado(CID.get("raiz", "c/%s/" % slug) + "hist/%s.enc.json" % d, (0,))
    with trava_indice():   # o processo de fundo pode ter gravado o dia agora: vale o que está no disco
        if os.path.exists(os.path.join(HIST, "index.json")):
            idx = indice_hist()
        v = idx["dias"].get(d)
        if not com_dados(v):
            return
        if not isinstance(v, dict):
            v = idx["dias"][d] = {"s": v}
        if st == "veio" and conferir and abre_com(e, senhas_abrir(slug, "hist")[0]):
            i = 0
        else:
            if os.path.exists(local):
                st, e = "", json.load(open(local))
            try:
                raw, i = decifrar(e, senhas_abrir(slug, "hist"))
            except Exception:
                if st != "veio":
                    _RECR["f"] += 1
                    feitos[nome] = "f"
                else:   # o arquivo veio inteiro e nenhuma chave abre: conta uma vez por execução
                    feitos[nome] = "x"
                    gravar_json(feitos, os.path.join(CACHE, "recripto.json"))
                    if not v.get("kx"):
                        v["kf"] = v.get("kf", 0) + 1
                        if v["kf"] >= ESTRAGADO:
                            v["kx"] = 1   # sai da conta; o arquivo fica
                    salvar_indice(idx, hoje, meus={d})
                return
            if conferir and i == 0:   # já regravado aqui, falta sair na publicação
                return
        if i:
            criptografar(raw, local, True, funcao="hist")
        _RECR["r" if i else "ok"] += 1
        if v.get("k") != marca_chave() or v.get("kf"):
            marcar_chave(v)
            salvar_indice(idx, hoje, meus={d})
    if not (conferir and i):
        feitos[nome] = secret


def recriptografar(limite):
    """Os dias do histórico sem a marca da chave atual passam para ela, os mais novos primeiro, no tempo que sobra de cada
    execução (e no mínimo RECRIPTO_MIN dias, ou MINIMO_TETO segundos). É o que acontece na troca da senha do site e na volta."""
    _RECR.update(r=0, ok=0, f=0)
    if not senhas_site()[0]:
        return
    feitos, k, t0 = ler_conferidos(), 0, time.time()
    presos = {n for n, x in feitos.items() if x == "f"}
    for fim, slug in [(f, c) for f in ((False, True) if presos else (False,)) for c in CIDADES]:
        usar_cidade(slug)
        try:
            idx = indice_hist()
        except RuntimeError:   # a cidade fica para a próxima execução
            continue
        for d, v in sorted(idx["dias"].items(), reverse=True):
            if not com_dados(v) or isinstance(v, dict) and (v.get("k") == marca_chave() or ja_contado(slug, d, v, feitos)):
                continue
            if (slug + "/" + d in presos) != fim:
                continue
            if (k >= RECRIPTO_MIN or time.time() - t0 >= MINIMO_TETO) and time.time() - _T0 >= limite:
                break
            k += 1
            regravar_dia(slug, d, idx, feitos)
    gravar_json(feitos, os.path.join(CACHE, "recripto.json"))


def conferir_regravacao():
    """Com SENHA_SITE_ANTIGA cadastrada: abre com a chave atual, um por um, os dias que o índice já dá como regravados, nas
    cidades em que o banco ainda guarda a chave anterior; uma cidade inteira de cada vez, começando pela que tem menos. No
    fim, a linha de totais. Quando ela mostrar "faltam 0" e "0 falhas" e nenhuma cidade tiver chave anterior no banco,
    SENHA_SITE_ANTIGA pode ser apagada."""
    nova, antiga = senhas_site()
    if not nova:
        return
    secret, feitos, alvo = _RODADA.get("s") or "nova", ler_conferidos(), []
    if antiga and secret == "nova":
        alvo = ultimo_envio()["ca"]
        if alvo is None:   # formato anterior e banco que não diz: todas. Formato novo: espera o banco responder
            alvo = [] if forte(nova) else list(CIDADES)
    pendente = lambda v: secret == "antiga" or not isinstance(v, dict) or v.get("k") != marca_chave()
    n = {"faltam": 0, "h": 0, "c": 0, "x": 0}
    try:
        idxs, filas, por_regravar = {}, {}, {}
        for slug, idx in indices():
            if slug in alvo:
                idxs[slug] = idx
                dias = [(d, v) for d, v in sorted(idx["dias"].items(), reverse=True) if com_dados(v)]
                filas[slug] = [d for d, v in dias if not pendente(v) and feitos.get(slug + "/" + d) != secret and not ja_contado(slug, d, v, feitos)]
                por_regravar[slug] = any(pendente(v) and not v.get("kx") for d, v in dias if isinstance(v, dict))
        t0, k = time.time(), 0
        acabou = lambda: ((k >= CONFERE_CHAVE_MIN or time.time() - t0 >= MINIMO_TETO)
                          and (time.time() - t0 >= CONFERE_CHAVE_SEG or time.time() - _T0 >= CONFERE_CHAVE_TETO))
        presos = {n for n, x in feitos.items() if x == "f"}
        ordem = sorted(filas, key=lambda c: (por_regravar[c], len(filas[c])))
        for fim, slug in [(f, c) for f in (False, True) for c in ordem]:
            usar_cidade(slug)
            for d in [d for d in filas[slug] if (slug + "/" + d in presos) == fim]:
                if acabou():
                    break
                k += 1
                regravar_dia(slug, d, idxs[slug], feitos, conferir=True)
    finally:
        gravar_json(feitos, os.path.join(CACHE, "recripto.json"))
        n["f"] = _RECR["f"]
        for slug in CIDADES:
            usar_cidade(slug)
            try:
                idx = indice_hist()
            except RuntimeError:   # cidade não conferida agora: o log não pode dizer que não faltou nada
                n["f"] += 1
                continue
            for d, v in idx["dias"].items():
                if not com_dados(v):
                    continue
                m = v if isinstance(v, dict) else {}
                n["h"] += m.get("k") == CRIPTO_HIST
                n["f"] += bool(m.get("kf")) and not m.get("kx")
                if m.get("kx"):
                    n["x"] += 1
                elif pendente(v):
                    n["faltam"] += 1
                elif slug in alvo and feitos.get(slug + "/" + d) != secret:
                    n["c"] += 1
        if antiga or _RECR["r"] or n["f"] or n["faltam"]:
            print("senha nova do site (senhas por cidade): %d dias do histórico regravados nesta rodada, %d já estavam com a senha nova, " % (_RECR["r"], _RECR["ok"])
                  + "%(f)d falhas, faltam %(faltam)d · dias com a chave do histórico: %(h)d · por conferir: %(c)d" % n
                  + (" · fora da conta: %(x)d" % n if n["x"] else "") + (" · a troca ainda não começou" if secret == "antiga" else ""))


def criptografar(raw, destino=None, comprimir=False, senha=None, it=None, funcao="painel"):
    """Grava um .enc.json. Sem senha: a chave da função na cidade atual (CID), tirada da senha da rodada; a senha do site só
    para arquivos de todas as cidades. O processo de fundo só grava com a decisão da coleta (conferir_decisao)."""
    destino = destino or SAIDA
    if not senhas_site()[0]:
        falha("cadastre o secret SENHA_SITE")
    if FUNDO[0]:
        conferir_decisao()
    if senha is None:
        senha = chave_leitura(funcao, (CID or {}).get("slug"), senha_rodada()) or senha_rodada()
    it = it or (ITERACOES if senha in senhas_site() else ITER_CIDADE)
    if comprimir:
        raw = gzip.compress(raw, 9)
    iv = os.urandom(12)
    ct = AESGCM(chave_de(senha, _SAL, it)).encrypt(iv, raw, None)
    b = lambda v: base64.b64encode(v).decode()
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    e = {"v": 1, "it": it, "sal": b(_SAL), "iv": b(iv), "dados": b(ct)}
    if comprimir:
        e["z"] = 1
    gravar_json(e, destino)
    print("ok:", os.path.basename(destino), os.path.getsize(destino) // 1024, "KB")


if __name__ == "__main__":
    if "--refazer" in sys.argv:
        sys.exit(refazer_saida())
    if "--esperar" in sys.argv:   # execuções antigas do laço da coleta: só espera o próximo horário de 5 em 5 min
        time.sleep(max(0, 300 - time.time() % 300))
        sys.exit(0)
    if "--dormir" in sys.argv:    # laço do processo de fundo: dorme até a coleta marcar dias para refazer
        dormir(int(sys.argv[sys.argv.index("--dormir") + 1]))
        sys.exit(0)
    try:
        gravar_json({"t": time.time()}, COLETANDO)   # avisa o processo de fundo que a coleta está rodando
    except Exception:
        pass
    try:
        main()
    finally:
        try:
            os.remove(COLETANDO)
        except OSError:
            pass
