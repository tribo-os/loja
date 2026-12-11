"""Consulta o índice empacotado, publicado a partir do catálogo do FreeBSD."""
from contextlib import closing
from pathlib import Path
import sqlite3
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

router = APIRouter(prefix='/api/loja/ports')
HERE = Path(__file__).resolve().parent
DB = next((p for p in (HERE/'ports.sqlite',HERE.parent/'ports.sqlite') if p.is_file()),HERE/'ports.sqlite')


def connect():
    conn = sqlite3.connect(DB.as_uri()+'?mode=ro&immutable=1',uri=True)
    conn.row_factory = sqlite3.Row
    return conn


def entry(key):
    with closing(connect()) as db:
        row=db.execute('SELECT id,name,origin,version,summary,description,category,license,website,download,installed_size,desktop,screen,caption,preview IS NOT NULL AS has_preview,icon IS NOT NULL AS has_icon FROM app WHERE id=?',(key,)).fetchone()
        return dict(row) if row else None


@router.get('')
def catalog(q:str=Query('',max_length=120), category:str=Query('',max_length=128), page:int=Query(1,ge=1,le=50000)):
    term=q.strip().replace('\\','\\\\').replace('%','\\%').replace('_','\\_')
    query = " WHERE (?='' OR category=?) AND (name LIKE ? ESCAPE '\\' OR id LIKE ? ESCAPE '\\' OR summary LIKE ? ESCAPE '\\')"
    values=(category,category,*(['%'+term+'%']*3))
    with closing(connect()) as db:
        total=db.execute('SELECT COUNT(*) FROM app'+query,values).fetchone()[0]
        count=12
        page=min(page,max(1,(total+count-1)//count))
        rows=db.execute('SELECT id,name,summary,category,icon IS NOT NULL AS has_icon FROM app'+query+
                        ' ORDER BY name COLLATE NOCASE,id LIMIT ? OFFSET ?',(*values,count,(page-1)*count)).fetchall()
        categories=[r[0] for r in db.execute('SELECT DISTINCT category FROM app ORDER BY category')]
        featured=[]
        if page==1 and not q.strip() and not category:
            featured=[dict(r) for r in db.execute("""SELECT id,name,summary,category
                FROM app WHERE id IN ('firefox','inkscape','vlc','xcalc','kdenlive','blender')
                AND preview IS NOT NULL ORDER BY CASE id WHEN 'inkscape' THEN 0 WHEN 'firefox' THEN 1 WHEN 'vlc' THEN 2 ELSE 3 END LIMIT 3""")]
        return dict(featured=featured,items=[dict(r) for r in rows],total=total,page=page,pages=(total+count-1)//count,categories=categories)


@router.get('/{key}/icon')
def icon(key:str):
    with closing(connect()) as db:
        row=db.execute('SELECT icon FROM app WHERE id=?',(key,)).fetchone()
    if not row or not row[0]:raise HTTPException(404)
    return Response(row[0],media_type='image/png',headers={'Cache-Control':'public, max-age=86400'})


@router.get('/{key}')
def detail(key:str):
    row=entry(key)
    if not row:raise HTTPException(404,'Aplicativo ausente no catálogo desta edição.')
    return row

@router.get('/{key}/preview')
def preview(key:str):
    with closing(connect()) as db:
        row=db.execute('SELECT preview FROM app WHERE id=?',(key,)).fetchone()
    if not row or not row[0]:raise HTTPException(404)
    return Response(row[0],media_type='image/webp',headers={'Cache-Control':'public, max-age=86400'})
