import hashlib
from io import BytesIO

import pytest
from pypdf import PdfReader, PdfWriter
from reader_next_api.repository import Repository
from reader_next_api.page_editing import edit_pages


def fixture(tmp_path):
    repo = Repository(tmp_path)
    pdf = PdfWriter()
    for width in (400, 500, 600):
        pdf.add_blank_page(width=width, height=800)
    data = BytesIO()
    pdf.write(data)
    doc = repo.add_document('test.pdf', data.getvalue())
    return repo, doc['id'], doc['sha256']


def test_swap_and_blank_preserve_learning_and_original(tmp_path):
    repo, doc, revision = fixture(tmp_path)
    original = repo.document_path(doc)
    note = repo.add_note(doc, 1, '', 'keep this')
    repo.save_ocr_page(doc, 1, 'first page text')
    repo.save_ocr_page(doc, 3, 'third page text')
    repo.save_position(doc, 1, 1.5, .2)
    repo.import_learning_structure(doc, [{'title':'A','page':1,'depth':0},{'title':'B','page':3,'depth':0}], [])
    from reader_next_api.chapters import chapter_key
    old = repo.get_imported_outline(doc)
    repo.save_chapter_summary(doc, chapter_key(doc, old, 0), 'A', 1, 2, 0, 'existing summary')
    repo.add_flashcard(doc, 3, 'excerpt', 'question', 'answer')
    task = repo.create_background_task('structure-summary', doc, 'old task')
    repo.update_background_task(task['id'], status='completed', result={'summary_request': {'outline': old, 'chapter_index': 0}})
    result = edit_pages(repo, doc, revision, [3, None, 2, 1])
    pages = PdfReader(repo.document_path(doc)).pages
    assert [float(page.mediabox.width) for page in pages] == [600, 400, 500, 400]
    assert repo.list_notes(doc)[0]['id'] == note['id']
    assert repo.list_notes(doc)[0]['page_number'] == 4
    assert repo.get_position(doc)['page_number'] == 4
    assert {row['page_number']: row['text'] for row in repo.list_ocr_pages(doc)} == {4:'first page text',1:'third page text'}
    assert [row['title'] for row in repo.get_imported_outline(doc)] == ['B','A']
    summary = repo.list_chapter_summaries(doc)[0]
    assert summary['content'] == 'existing summary'
    assert (summary['start_page'], summary['end_page']) == (3,4)
    assert repo.list_flashcards(doc)[0]['page_number'] == 1
    request = repo.background_task(task['id'])['result']['summary_request']
    assert request['outline'][request['chapter_index']]['title'] == 'A'
    assert request['outline'][request['chapter_index']]['page'] == 4
    assert hashlib.sha256(original.read_bytes()).hexdigest() == revision
    assert result['page_count'] == 4
    assert list((tmp_path/'backups').glob('*/reader.db'))
    with pytest.raises(RuntimeError):
        edit_pages(repo, doc, revision, [1,2,3,4])


@pytest.mark.parametrize('pages', [[1,1,3],[],[1,2,3,4]])
def test_invalid_page_list_keeps_original(tmp_path, pages):
    repo, doc, revision = fixture(tmp_path)
    original = repo.document_path(doc)
    with pytest.raises(ValueError):
        edit_pages(repo, doc, revision, pages)
    assert repo.document_path(doc) == original
    assert not (tmp_path/'backups').exists()


def test_http_revision_conflict_and_validation(tmp_path):
    from fastapi.testclient import TestClient
    from reader_next_api.application import create_app
    with TestClient(create_app(tmp_path)) as client:
        repo = client.app.state.runtime.repository
        pdf = PdfWriter()
        pdf.add_blank_page(width=400, height=800)
        content = BytesIO()
        pdf.write(content)
        doc = repo.add_document('fixture.pdf', content.getvalue())['id']
        endpoint = f'/api/documents/{doc}/pages'
        current = client.get(endpoint).json()
        assert client.put(endpoint, json={'expected_revision':current['revision'],'pages':[1,1]}).status_code == 422
        assert client.put(endpoint, json={'expected_revision':current['revision'],'pages':[None,1]}).status_code == 200
        assert client.put(endpoint, json={'expected_revision':current['revision'],'pages':[1,2]}).status_code == 409
        assert client.get(endpoint).json()['page_count'] == 2


def test_deletion_detaches_notes_and_preserves_snapshot(tmp_path):
    repo, doc, revision = fixture(tmp_path)
    repo.add_note(doc, 2, '', 'deleted page note remains')
    repo.add_flashcard(doc, 2, 'source', 'keep question', 'keep answer')
    repo.save_ocr_page(doc, 2, 'removed text')
    repo.save_position(doc, 2, 1, .35)
    repo.import_learning_structure(doc, [{'title':'Only deleted','page':2,'depth':0}], [])
    result = edit_pages(repo, doc, revision, [1,3])
    assert result['page_count'] == 2
    assert repo.list_notes(doc)[0]['page_number'] is None
    assert repo.list_flashcards(doc)[0]['page_number'] is None
    assert repo.get_position(doc)['page_number'] == 2
    assert repo.list_ocr_pages(doc) == []
    assert len(PdfReader(repo.document_path(doc)).pages) == 2
    assert repo.get_imported_outline(doc)[0]['page'] == 2
    import sqlite3
    with sqlite3.connect(result['snapshot'] + '/reader.db') as db:
        assert db.execute('SELECT page_number FROM notes').fetchone()[0] == 2
