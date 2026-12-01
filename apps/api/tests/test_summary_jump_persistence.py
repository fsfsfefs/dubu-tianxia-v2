from io import BytesIO
from pypdf import PdfWriter
from fastapi.testclient import TestClient
from reader_next_api.application import create_app


def test_summary_jump_size_survives_application_restart(tmp_path):
    writer = PdfWriter()
    writer.add_blank_page(width=600, height=800)
    stream = BytesIO()
    writer.write(stream)
    with TestClient(create_app(tmp_path)) as client:
        doc = client.app.state.runtime.repository.add_document('book.pdf', stream.getvalue())
        url = f"/api/documents/{doc['id']}/chapter-drafts"
        draft = client.post(url, data={'chapter_key': doc['id'] + ':ch-test', 'chapter_title': 'test', 'start_page': 1, 'depth': 0},
                            files={'file': ('summary.pdf', stream.getvalue(), 'application/pdf')}).json()['draft']
        endpoint = url + '/' + draft['id'] + '/links'
        link = {'anchor': 1, 'page': 1, 'label': 'saved jump', 'rect': {'x': .2, 'y': .3, 'width': .28, 'height': .06}}
        saved = client.post(endpoint, json=link)
        assert saved.status_code == 201
        identity = saved.json()['draft']['links'][0]['id']
        link['rect']['width'] = .45
        link['rect']['height'] = .12
        assert client.put(endpoint + '/' + identity, json=link).status_code == 200
    with TestClient(create_app(tmp_path)) as client:
        restored = client.get(url).json()['drafts'][0]['links']
        assert restored == [{'id': identity, **link}]
