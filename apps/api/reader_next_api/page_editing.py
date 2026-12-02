"""Publish immutable PDF revisions with transactional page-reference updates."""
import hashlib
import os
import json
import shutil
import sqlite3
from uuid import uuid4

from pypdf import PdfReader, PdfWriter
from .compatibility import _pdf_outline
from .chapters import chapter_key


def edit_pages(repo, document_id, revision, pages):
    path = repo.document_path(document_id)
    with repo.connect() as connection:
        current = connection.execute('SELECT sha256 FROM documents WHERE id=?', (document_id,)).fetchone()
    if current is None or current['sha256'] != revision:
        raise RuntimeError('页面已发生变化，请重新打开页面编辑器。')
    reader = PdfReader(path)
    count = len(reader.pages)
    originals = [page for page in pages if page is not None]
    if not pages or len(set(originals)) != len(originals) or any(type(page) is not int or not 1 <= page <= count for page in originals) or pages.count(None) > 100:
        raise ValueError('至少保留一页，原页不可重复且必须在有效范围内，单次最多插入100张空白页。')
    mapping = {old: new for new, old in enumerate(pages, 1) if old is not None}
    def destination(old):
        if old in mapping:
            return mapping[old]
        following = next((page for page in sorted(mapping) if page >= old), max(mapping, default=0))
        return mapping.get(following, 1)
    outline = [{key: node[key] for key in ('title', 'page', 'depth')} for node in repo.get_imported_outline(document_id)] or _pdf_outline(path)
    indexed = sorted(enumerate(outline), key=lambda pair: destination(pair[1]['page']))
    updated = [{**node, 'page': destination(node['page'])} for _, node in indexed]
    # Moving a child ahead of its parent can invalidate the old hierarchy.
    for index, node in enumerate(updated):
        node['depth'] = min(node['depth'], updated[index-1]['depth'] + 1) if index else 0
    identities = {chapter_key(document_id, outline, old): chapter_key(document_id, updated, new) for new, (old, _) in enumerate(indexed)}
    snapshot = repo.root / 'backups' / ('page-edit-' + uuid4().hex)
    snapshot.mkdir(parents=True)
    # A consistent whole-database recovery point, plus the original PDF.
    with repo.connect() as source, sqlite3.connect(snapshot / 'reader.db') as backup:
        source.backup(backup)
    try:
        os.link(path, snapshot / path.name)
    except OSError:
        shutil.copy2(path, snapshot / path.name)
    output = repo.documents_dir / (uuid4().hex + '.pdf')
    writer = PdfWriter()
    for old in pages:
        if old is None:
            box = reader.pages[0].mediabox
            writer.add_blank_page(width=float(box.width), height=float(box.height))
        else:
            writer.add_page(reader.pages[old-1])
    parents = {}
    for node in updated:
        parents[node['depth']] = writer.add_outline_item(node['title'], node['page']-1, parent=parents.get(node['depth']-1))
    committed = False
    try:
        with output.open('wb') as stream:
            writer.write(stream)
        with output.open('rb') as stream:
            digest = hashlib.file_digest(stream, 'sha256').hexdigest()
        with repo.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT sha256 FROM documents WHERE id=?', (document_id,)).fetchone()
            if row is None or row['sha256'] != revision:
                raise RuntimeError('教材版本已更新，请重新打开编辑器。')
            db.execute('CREATE TEMP TABLE page_mapping(old INTEGER PRIMARY KEY, new INTEGER NOT NULL)')
            db.executemany('INSERT INTO page_mapping VALUES(?,?)', mapping.items())
            for table in ('notes', 'highlights', 'flashcards', 'reading_positions', 'ocr_pages', 'rag_chunks'):
                if table in ('highlights', 'ocr_pages', 'rag_chunks'):
                    db.execute(f'DELETE FROM {table} WHERE document_id=? AND page_number NOT IN (SELECT old FROM page_mapping)', (document_id,))
                # Stage negative numbers so swaps cannot collide with composite unique keys.
                if table == 'reading_positions':
                    position = db.execute('SELECT page_number FROM reading_positions WHERE document_id=?', (document_id,)).fetchone()
                    if position and position['page_number'] not in mapping:
                        db.execute('UPDATE reading_positions SET page_number=? WHERE document_id=?', (destination(position['page_number']), document_id))
                        continue
                db.execute(f'UPDATE {table} SET page_number=-page_number WHERE document_id=?', (document_id,))
                db.execute(f'UPDATE {table} SET page_number=(SELECT new FROM page_mapping WHERE old=-{table}.page_number) WHERE document_id=?', (document_id,))
            if repo.rag_fts_available:
                db.execute('DELETE FROM rag_chunks_fts WHERE document_id=?', (document_id,))
                db.execute('INSERT INTO rag_chunks_fts(chunk_id,document_id,page_number,content) SELECT id,document_id,page_number,content FROM rag_chunks WHERE document_id=?', (document_id,))
            for table in ('chapter_summaries', 'summary_gaps', 'chapter_drafts'):
                rows = db.execute(f'SELECT rowid AS edit_id,* FROM {table} WHERE document_id=?', (document_id,)).fetchall()
                # Temporarily namespace keys to avoid collisions while remapping.
                db.execute(f"UPDATE {table} SET chapter_key='page-edit:' || chapter_key WHERE document_id=?", (document_id,))
                for row in rows:
                    covered = [mapping[p] for p in range(row['start_page'], row['end_page']+1) if p in mapping]
                    key = identities.get(row['chapter_key'], row['chapter_key'])
                    db.execute(f'UPDATE {table} SET chapter_key=?,start_page=?,end_page=? WHERE rowid=?', (key if covered else 'deleted:' + key, min(covered) if covered else destination(row['start_page']), max(covered) if covered else destination(row['start_page']), row['edit_id']))
                    if table == 'chapter_drafts':
                        links = json.loads(row['links'])
                        for link in links:
                            link['page'] = destination(link['page'])
                        db.execute('UPDATE chapter_drafts SET links=? WHERE id=?', (json.dumps(links, ensure_ascii=False), row['id']))
            db.execute('DELETE FROM document_outlines WHERE document_id=?', (document_id,))
            for index, node in enumerate(updated):
                db.execute("INSERT INTO document_outlines(document_id,position,title,page_number,depth,source) VALUES(?,?,?,?,?,'import')", (document_id,index,node['title'],node['page'],node['depth']))
            # Checkpoints reference the original text segmentation and must be rebuilt.
            db.execute('DELETE FROM summary_checkpoints WHERE document_id=?', (document_id,))
            for task in db.execute('SELECT id,result_json FROM background_tasks WHERE document_id=?', (document_id,)).fetchall():
                result = json.loads(task['result_json'])
                request = result.get('summary_request')
                if not request or not request.get('outline'):
                    continue
                previous = request['outline']
                reordered = sorted(enumerate(previous), key=lambda pair: destination(pair[1]['page']))
                request['outline'] = [{**node, 'page': destination(node['page'])} for _, node in reordered]
                for index, node in enumerate(request['outline']):
                    node['depth'] = min(node['depth'], request['outline'][index-1]['depth']+1) if index else 0
                selected = request.get('chapter_index')
                if selected is not None:
                    request['chapter_index'] = next(index for index, (old, _) in enumerate(reordered) if old == selected)
                db.execute('UPDATE background_tasks SET result_json=? WHERE id=?', (json.dumps(result, ensure_ascii=False), task['id']))
            db.execute('UPDATE documents SET filename=?,sha256=?,byte_size=? WHERE id=?', (output.name,digest,output.stat().st_size,document_id))
        committed = True
    finally:
        if not committed:
            output.unlink(missing_ok=True)
    return {'revision': digest, 'page_count': len(pages), 'snapshot': str(snapshot)}
