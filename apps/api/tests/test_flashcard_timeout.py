import asyncio
from types import SimpleNamespace
import httpx
import pytest
from fastapi import HTTPException
from reader_next_api.routes import learning
from reader_next_api.schemas import FlashcardGenerateInput


def run_request(complete, disconnected=False):
    saved=[]
    async def is_disconnected():
        return disconnected
    repository=SimpleNamespace(document_path=lambda _: None, profile=lambda _: SimpleNamespace(id='model'), add_flashcards=lambda *args: saved.append(args) or [{'id':'saved'}])
    runtime=SimpleNamespace(repository=repository, credential_store=SimpleNamespace(get=lambda _: 'fake-key'), provider=SimpleNamespace(complete=complete))
    endpoint=next(route.endpoint for route in learning.create_router(runtime).routes if route.name=='generate_flashcards')
    payload=FlashcardGenerateInput(profile_id='model',page_number=1,excerpt='题目')
    return endpoint('book',payload,SimpleNamespace(is_disconnected=is_disconnected)),saved


def test_recognition_passes_its_own_five_minute_timeout():
    observed=[]
    async def complete(*args,**options):
        observed.append(options['timeout'])
        return '[{"question":"题目","answer":"答案","explanation":"理由"}]'
    request,saved=run_request(complete)
    assert asyncio.run(request)['flashcards']==[{'id':'saved'}]
    assert observed==[300]
    assert len(saved)==1


def test_recognition_reports_provider_timeout_without_saving_cards():
    async def complete(*args,**options):
        raise httpx.ReadTimeout('slow')
    request,saved=run_request(complete)
    with pytest.raises(HTTPException) as error:
        asyncio.run(request)
    assert error.value.status_code==504
    assert '5分钟' in error.value.detail
    assert saved==[]


def test_recognition_total_timeout_cancels_call_before_save(monkeypatch):
    monkeypatch.setattr(learning,'FLASHCARD_GENERATION_TIMEOUT',.01)
    cancelled=[]
    async def complete(*args,**options):
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.append(True)
    request,saved=run_request(complete)
    with pytest.raises(HTTPException) as error:
        asyncio.run(request)
    assert error.value.status_code==504
    assert cancelled==[True] and saved==[]


def test_recognition_does_not_save_after_disconnect():
    async def complete(*args,**options):
        return '[{"question":"题目","answer":"答案"}]'
    request,saved=run_request(complete,disconnected=True)
    with pytest.raises(HTTPException) as error:
        asyncio.run(request)
    assert error.value.status_code==499 and saved==[]
