from io import BytesIO
from types import SimpleNamespace
import json
import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from reader_next_api.application import create_app
from reader_next_api.domain import ModelProfile
from reader_next_api.document_outline import validate_outline, parse_outline, outline_evidence


@pytest.fixture
def setup(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        runtime=client.app.state.runtime
        writer=PdfWriter()
        for _ in range(4): writer.add_blank_page(width=595,height=842)
        buffer=BytesIO();writer.write(buffer)
        book=runtime.repository.add_document('test.pdf',buffer.getvalue())
        runtime.repository.save_profile(ModelProfile('test','Test','https://example.com/chat/completions','fake'))
        for page in range(1,5):runtime.repository.save_ocr_page(book['id'],page,f'第{page}章 原文标题及内容')
        calls=[]
        async def complete(profile,key,**kwargs):
            calls.append((profile.id,kwargs))
            return json.dumps([{'title':'第一章','page':1,'depth':0},{'title':'第二章','page':3,'depth':0}])
        runtime.provider=SimpleNamespace(complete=complete)
        runtime.credential_store=SimpleNamespace(get=lambda _: 'test-key')
        yield client,runtime,book['id'],calls,writer


def test_existing_bookmarks_win_without_model_call(setup):
    client,runtime,doc,calls,writer=setup
    writer.add_outline_item('原有第一章',0)
    writer.add_outline_item('原有第二章',2)
    with runtime.repository.document_path(doc).open('wb') as stream:writer.write(stream)
    url=f'/api/documents/{doc}/outline'
    original=client.get(url).json()
    assert original['source']=='pdf'
    assert [item['page'] for item in original['outline']]==[1,3]
    result=client.post(url+'/generate',json={'profile_id':'nonexistent'})
    assert result.status_code==200 and not result.json()['generated']
    assert calls==[]


def test_ai_is_reviewable_draft_then_shared_save_and_stale_protection(setup):
    client,runtime,doc,calls,_=setup
    url=f'/api/documents/{doc}/outline'
    before=client.get(url).json()
    draft=client.post(url+'/generate',json={'profile_id':'test'})
    assert draft.status_code==200
    assert draft.json()['generated'] and draft.json()['revision']==before['revision']
    assert runtime.repository.get_imported_outline(doc)==[]
    assert 'PDF实际第4页' in calls[0][1]['prompt']
    assert '印刷页码须转换' in calls[0][1]['system']
    assert calls[0][1]['timeout'] == 300
    runtime.repository.save_chapter_summary(doc,doc+':__book__','全书',1,4,0,'已有总结')
    items=draft.json()['outline'];items[1]['title']='人工校对第二章';items[1]['page']=4
    saved=client.put(url,json={'outline':items,'expected_revision':before['revision']})
    assert saved.status_code==200 and saved.json()['outline']==items
    assert client.get(url).json()['outline']==items
    assert runtime.repository.list_chapter_summaries(doc)[0]['content']=='已有总结'
    assert client.put(url,json={'outline':items,'expected_revision':before['revision']}).status_code==409
    assert not client.post(url+'/generate',json={'profile_id':'test'}).json()['generated']
    assert len(calls)==1


@pytest.mark.parametrize('items',[
    [{'title':'章节','page':5,'depth':0}],
    [{'title':'章节','page':1,'depth':1}],
    [{'title':'章节','page':3,'depth':0},{'title':'另一章','page':2,'depth':0}],
    [{'title':'章节','page':1,'depth':0},{'title':'另一章','page':2,'depth':2}],
    [{'title':'  ','page':1,'depth':0}],
])
def test_invalid_or_invented_page_and_hierarchy_never_saved(setup,items):
    client,runtime,doc,_,_=setup
    url=f'/api/documents/{doc}/outline'
    revision=client.get(url).json()['revision']
    result=client.put(url,json={'outline':items,'expected_revision':revision})
    assert result.status_code==422
    assert runtime.repository.get_imported_outline(doc)==[]


def test_busy_book_and_missing_model_key_do_not_mutate(setup):
    client,runtime,doc,calls,_=setup
    url=f'/api/documents/{doc}/outline'
    revision=client.get(url).json()['revision']
    runtime.task_manager.book_busy=lambda _:True
    assert client.put(url,json={'outline':[{'title':'章节','page':1,'depth':0}],'expected_revision':revision}).status_code==409
    runtime.credential_store.get=lambda _:None
    assert client.post(url+'/generate',json={'profile_id':'test'}).status_code==409
    assert calls==[] and runtime.repository.get_imported_outline(doc)==[]


def test_invalid_ai_output_and_unreadable_document_preserve_original(setup):
    client,runtime,doc,calls,_=setup
    async def bad(*args,**kwargs):return '[{"title":"虚构页","page":90,"depth":0}]'
    runtime.provider.complete=bad
    url=f'/api/documents/{doc}/outline'
    assert client.post(url+'/generate',json={'profile_id':'test'}).status_code==422
    with runtime.repository.connect() as connection:connection.execute('DELETE FROM ocr_pages WHERE document_id=?',(doc,))
    assert client.post(url+'/generate',json={'profile_id':'test'}).status_code==422
    assert runtime.repository.get_imported_outline(doc)==[]


def test_parser_rejects_bad_json_and_noninteger_pages():
    for raw in ['broken','[{"title":"x",','[{"title":"x","page":true,"depth":0}]']:
        with pytest.raises(ValueError):parse_outline(raw,10)
    assert parse_outline('```json\n[{"title":"x","page":1,"depth":0}]\n```',2)[0]['page']==1


def test_concurrent_outline_edits_reject_the_stale_writer(setup):
    from concurrent.futures import ThreadPoolExecutor
    client,runtime,doc,_,_=setup
    url=f'/api/documents/{doc}/outline'
    revision=client.get(url).json()['revision']
    def save(title):
        return client.put(url,json={'outline':[{'title':title,'page':1,'depth':0}],'expected_revision':revision}).status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(save,['编辑甲','编辑乙']))
    assert sorted(results)==[200,409]
    assert len(runtime.repository.get_imported_outline(doc))==1


@pytest.mark.parametrize("failure", ["network", "deadline"])
def test_outline_timeout_preserves_learning_data_and_does_not_retry(setup, monkeypatch, failure):
    import asyncio
    import httpx
    from reader_next_api.routes import outline
    client, runtime, doc, _, _ = setup
    runtime.repository.save_chapter_summary(doc, doc+":__book__", "已有总结", 1, 4, 0, "保留正文")
    attempts, cancelled = [], []
    async def slow(*args, **kwargs):
        attempts.append(kwargs)
        if failure == "network":
            raise httpx.ReadTimeout("slow model")
        try:
            await asyncio.sleep(1)
        finally:
            cancelled.append(True)
    runtime.provider.complete = slow
    if failure == "deadline":
        monkeypatch.setattr(outline, "OUTLINE_GENERATION_TIMEOUT", .01)
    url = f"/api/documents/{doc}/outline"
    before = client.get(url).json()
    result = client.post(url+"/generate", json={"profile_id": "test"})
    assert result.status_code == 504
    assert "目录模型连接或响应超时" in result.json()["detail"]
    assert "未被覆盖" in result.json()["detail"]
    assert len(attempts) == 1
    if failure == "deadline":
        assert cancelled == [True]
    assert client.get(url).json() == before
    assert runtime.repository.list_chapter_summaries(doc)[0]["content"] == "保留正文"


@pytest.mark.parametrize('incomplete', [False, True])
def test_outline_responses_fix_does_not_save_partial_drafts_or_retry(setup, incomplete):
    import httpx
    from reader_next_api.providers import OpenAICompatibleProvider
    client,runtime,doc,_,_=setup
    runtime.repository.save_profile(ModelProfile('ark','Ark','https://ark.cn-beijing.volces.com/api/v3/responses','doubao-seed-evolving',max_tokens=8000))
    runtime.repository.save_chapter_summary(doc,doc+':__book__','全书',1,4,0,'已有总结保留')
    output='[{"title":"知识表示","page":1,"depth":0}]'
    body=[]
    class ModelClient:
        async def post(self,url,**kwargs):
            body.append(kwargs['json'])
            payload={'output_text':'','status':'completed','output':[{'type':'message','content':[{'type':'output_text','text':output}]}]}
            if incomplete:
                payload.update(status='incomplete',incomplete_details={'reason':'max_output_tokens'})
            return httpx.Response(200,json=payload,request=httpx.Request('POST',url))
    runtime.provider=OpenAICompatibleProvider(ModelClient())
    url=f'/api/documents/{doc}/outline'
    result=client.post(url+'/generate',json={'profile_id':'ark'})
    assert len(body)==1 and body[0]['thinking']=={'type':'disabled'}
    assert body[0]['max_output_tokens']==8000
    assert runtime.repository.profile('ark').max_tokens==8000
    if incomplete:
        assert result.status_code==502 and 'max_output_tokens' in result.json()['detail']
    else:
        assert result.status_code==200 and result.json()['outline'][0]['title']=='知识表示'
    assert runtime.repository.get_imported_outline(doc)==[]
    assert runtime.repository.list_chapter_summaries(doc)[0]['content']=='已有总结保留'


@pytest.mark.parametrize('rows', [
    [{'title':'后章','page':3,'depth':0},{'title':'先章','page':1,'depth':0},{'title':'同页小节','page':1,'depth':1}],
    [{'title':'首项跳级','page':1,'depth':2},{'title':'下一章','page':3,'depth':0}],
])
def test_invalid_order_or_depth_is_editable_draft_but_cannot_be_saved(setup, rows):
    client,runtime,doc,_,_=setup
    attempts=[]
    async def complete(*args,**kwargs):
        attempts.append(kwargs)
        return json.dumps(rows)
    runtime.provider.complete=complete
    runtime.repository.save_chapter_summary(doc,doc+':__book__','全书',1,4,0,'原总结保留')
    url=f'/api/documents/{doc}/outline'
    before=client.get(url).json()
    response=client.post(url+'/generate',json={'profile_id':'test'})
    assert response.status_code==200 and response.json()['generated']
    draft=response.json()
    assert draft['outline']==rows and draft['revision']==before['revision']
    assert '草稿需要校对' in draft['message'] and len(attempts)==1
    assert runtime.repository.get_imported_outline(doc)==[]
    assert client.put(url,json={'outline':rows,'expected_revision':draft['revision']}).status_code==422
    corrected=sorted([dict(row,depth=0) for row in rows],key=lambda row:row['page'])
    saved=client.put(url,json={'outline':corrected,'expected_revision':draft['revision']})
    assert saved.status_code==200 and saved.json()['outline']==corrected
    assert runtime.repository.list_chapter_summaries(doc)[0]['content']=='原总结保留'


def test_draft_parser_still_rejects_unsafe_shape_and_out_of_range_pages():
    for raw in ['broken','[{"title":"x","page":90,"depth":0}]','[{"title":"x","page":true,"depth":0}]','[{"title":"x","page":1,"depth":21}]']:
        with pytest.raises(ValueError):
            parse_outline(raw,4,draft=True)
