"""Tribo OS application identities, service resolution and system-granted roles."""
import json
import re
from pathlib import Path
from uuid import UUID
from fastapi import HTTPException

POLICY = json.loads(Path(__file__).with_name('tribo-policy.json').read_text())
SERVICE = re.compile(r'[a-z][a-z0-9.-]{0,79}')

def validate(app):
    uid = UUID(app['uuid'])
    if str(uid) != app['uuid'] or app['id'] != app['publicador']+'--'+uid.hex:
        raise ValueError('Identidade divergente')
    if app['tipo'] not in ('web','sistema') or app['entrada'] != 'index.html':
        raise ValueError('Tipo ou entrada inválida')
    for key in ('servicos','dependencias','permissoes'):
        values = app[key]
        if not isinstance(values,list) or len(values)!=len(set(values)) or not all(SERVICE.fullmatch(v) for v in values):
            raise ValueError('Contrato inválido')
    for service in app['servicos']:
        owner = POLICY['owners'].get(service)
        if owner and owner != app['id']:
            raise ValueError('Serviço reservado')
    return app

def mount_name(app):
    return POLICY['mounts'].get(app['id'],app['id'])

def bindings(root):
    resolved = {}
    for ident, mount in POLICY['mounts'].items():
        if (root/mount/'index.html').is_file() or (root/(mount+'.link')).is_file():
            for service, owner in POLICY['owners'].items():
                if ident==owner:
                    resolved[service]=mount
    for receipt in root.glob('*/.origem-git.json'):
        mount=receipt.parent.name
        if mount.startswith('.') or not (receipt.parent/'index.html').is_file():
            continue
        try:
            app=validate(json.loads(receipt.read_text()))
        except (ValueError,KeyError,TypeError,AttributeError,OSError):
            continue
        if mount_name(app)!=mount:
            continue
        for name in app['servicos']:
            if resolved.setdefault(name,mount)!=mount:
                raise HTTPException(409,'Serviço duplicado: '+name)
    return resolved

def resolve(root, name):
    try:
        return bindings(root)[name]
    except KeyError:
        raise HTTPException(409,'Serviço não instalado: '+name)

def check_dependencies(root, app):
    provided=bindings(root)
    missing=set(app['dependencias'])-provided.keys()
    if missing:
        raise HTTPException(409,'Instale o provedor de '+', '.join(sorted(missing)))
    for service in app['servicos']:
        if provided.get(service,mount_name(app)) != mount_name(app):
            raise HTTPException(409,'Serviço já registrado: '+service)
