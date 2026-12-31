#!/usr/bin/env python3
"""Confere se a chave de publicar (IG_PUBLICAR_TOKEN) alcança os Instagrams da Agenda: Belle e Gestão de Estética.

Só leitura: não publica, não agenda e não muda nada na Meta. Roda em .github/workflows/meta-perfis.yml.
O log do repositório é público, então mostra só sim ou não para as contas da lista, nunca a chave nem outras páginas.
"""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

API = 'https://graph.facebook.com/v23.0'
TOKEN = os.environ.get('IG_PUBLICAR_TOKEN', '').strip()
CONTAS = ['bellesoftware', 'gestaodeestetica']


def ler(caminho, **params):
    params['access_token'] = TOKEN
    try:
        with urllib.request.urlopen(API + '/' + caminho + '?' + urllib.parse.urlencode(params), timeout=60) as r:
            return json.load(r).get('data', [])
    except urllib.error.HTTPError as e:
        try:
            err = json.load(e).get('error', {})
        except ValueError:
            err = {}
        sys.exit('A Meta recusou: %s (código %s)' % (err.get('message', 'erro'), err.get('code', e.code)))
    except urllib.error.URLError:
        sys.exit('A Meta não respondeu.')


def main():
    if not TOKEN:
        sys.exit('Falta o segredo IG_PUBLICAR_TOKEN.')
    pags = {(p.get('instagram_business_account') or {}).get('username', '').lower(): p
            for p in ler('me/accounts', fields='name,tasks,instagram_business_account{id,username}', limit=100)}
    for conta in CONTAS:
        p = pags.get(conta)
        if p:
            print('::notice::@%s: a chave alcança (id %s). Pode publicar: %s.' % (
                conta, p['instagram_business_account']['id'], 'sim' if 'CREATE_CONTENT' in p.get('tasks', []) else 'não'))
        else:
            print('::warning::@%s: a chave não alcança esta conta.' % conta)


if __name__ == '__main__':
    main()
