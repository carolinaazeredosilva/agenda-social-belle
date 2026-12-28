"""Envia arquivos de métricas para a tabela protegida do app, no lugar do git push.

Uso: python scripts/publicar_painel.py trafego/paid-traffic-7d.json [outros]
Variáveis: PAINEL_URL (endereço da função painel-dados) e PAINEL_CHAVE. Sem elas, avisa e não faz nada.
"""
import json
import os
import sys
import urllib.error
import urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def enviar(rel, url, chave):
    with open(os.path.join(RAIZ, rel), encoding='utf-8') as f:
        corpo = json.dumps({'chave': rel.replace('\\', '/'), 'dados': json.load(f)}).encode()
    req = urllib.request.Request(url, data=corpo, method='POST', headers={'Content-Type': 'application/json', 'x-painel-chave': chave})
    with urllib.request.urlopen(req, timeout=40) as r:
        return r.status == 200


def main(arquivos):
    url, chave = os.environ.get('PAINEL_URL'), os.environ.get('PAINEL_CHAVE')
    if not url or not chave:
        print('PAINEL_URL ou PAINEL_CHAVE ausente: nada enviado.')
        return 0
    falhas = 0
    for a in arquivos:
        try:
            enviar(a, url, chave)
            print('enviado', a)
        except (OSError, ValueError, urllib.error.URLError) as e:
            falhas += 1
            print('falhou', a, getattr(e, 'code', type(e).__name__))
    return 1 if falhas else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
