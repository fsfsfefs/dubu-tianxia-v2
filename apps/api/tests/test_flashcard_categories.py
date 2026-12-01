import sqlite3
import pytest
from fastapi.testclient import TestClient
from reader_next_api.application import create_app
from reader_next_api.repository import Repository
from reader_next_api.migrations import migrate, MIGRATIONS
from reader_next_api.book_backup import create_book_backup, inspect_book_backup, install_book_backup
from reader_next_api.full_backup import create_full_backup, inspect_backup, install_full_backup


def test_category_api_preserves_cards_and_isolates_books(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        repo = client.app.state.runtime.repository
        doc = repo.add_document('a.pdf', b'%PDF-1.7\na')
        other = repo.add_document('b.pdf', b'%PDF-1.7\nb')
        card = repo.add_flashcard(doc['id'], 1, 'source', 'question', 'answer', 'explanation')
        reviewed = repo.review_flashcard(doc['id'], card['id'], True)
        base = f"/api/documents/{doc['id']}"
        cats = base + '/flashcard-categories'
        move = base + f"/flashcards/{card['id']}/category"
        assert card['category'] == ''
        assert client.post(cats, json={'name': '  错题  '}).json()['name'] == '错题'
        assert client.post(cats, json={'name': '错题'}).status_code == 422
        assert client.post(cats, json={'name': '  '}).status_code == 422
        assert client.put(move, json={'category': '错题'}).json()['flashcard']['category'] == '错题'
        assert client.put(move, json={'category': '不存在'}).status_code == 404
        assert client.put(f"/api/documents/{other['id']}/flashcards/{card['id']}/category", json={'category': ''}).status_code == 404
        assert client.get(f"/api/documents/{other['id']}/flashcard-categories").json()['categories'] == []
        assert client.post(cats + '/rename', json={'name': '错题', 'new_name': '重点/难题'}).status_code == 200
        assert client.post(cats, json={'name': '练习'}).status_code == 200
        assert client.post(cats + '/rename', json={'name': '重点/难题', 'new_name': '练习'}).status_code == 422
    reopened = Repository(tmp_path)
    saved = reopened.list_flashcards(doc['id'])[0]
    assert saved == {**reviewed, 'category': '重点/难题'}
    reopened.delete_flashcard_category(doc['id'], '重点/难题')
    assert reopened.list_flashcards(doc['id'])[0] == reviewed
    assert [c['name'] for c in reopened.list_flashcard_categories(doc['id'])] == ['练习']


def test_legacy_cards_upgrade_without_losing_reviews(tmp_path):
    root = tmp_path / 'legacy'; root.mkdir()
    with sqlite3.connect(root / 'reader.db') as db:
        migrate(db, MIGRATIONS[:-1])
        db.execute("INSERT INTO documents(id,filename,title,sha256,byte_size) VALUES ('old','old.pdf','旧书','hash',10)")
        db.execute("INSERT INTO flashcards(id,document_id,question,answer,review_count,mastered,explanation) VALUES ('card','old','问题','答案',5,1,'解释')")
    repo = Repository(root)
    assert repo.list_flashcards('old')[0]['category'] == ''
    assert repo.list_flashcards('old')[0]['review_count'] == 5
    assert repo.list_flashcards('old')[0]['explanation'] == '解释'


def test_category_single_and_full_backup_roundtrip(tmp_path):
    root = tmp_path / 'source'
    repo = Repository(root)
    doc = repo.add_document('book.pdf', b'%PDF-1.7\nbackup')
    repo.create_flashcard_category(doc['id'], '错题')
    repo.create_flashcard_category(doc['id'], '空分类')
    card = repo.add_flashcard(doc['id'], 2, 'source', 'question', 'answer')
    repo.review_flashcard(doc['id'], card['id'], True)
    repo.move_flashcard(doc['id'], card['id'], '错题')
    archive = tmp_path / 'book.zip'
    create_book_backup(repo, doc['id'], archive)
    stage = tmp_path / 'book-stage'
    data = inspect_book_backup(archive, stage)
    target = Repository(tmp_path / 'target')
    report = install_book_backup(target, data, stage / 'document.pdf')
    imported = report['document_id']
    assert {c['name'] for c in target.list_flashcard_categories(imported)} == {'错题','空分类'}
    restored = target.list_flashcards(imported)[0]
    assert restored['category'] == '错题' and restored['review_count'] == 1 and restored['mastered'] == 1
    full = tmp_path / 'full.zip'
    create_full_backup(root, full)
    full_stage = tmp_path / 'full-stage'
    inspect_backup(full, full_stage)
    destination = tmp_path / 'full-target'
    Repository(destination)
    install_full_backup(destination, full_stage)
    assert Repository(destination).list_flashcards(doc['id'])[0]['category'] == '错题'
    # Replacing a single book clears obsolete categories while retaining the imported set.
    target.create_flashcard_category(imported, 'obsolete')
    install_book_backup(target, data, stage / 'document.pdf', replace_existing=True)
    assert {c['name'] for c in target.list_flashcard_categories(imported)} == {'错题','空分类'}
