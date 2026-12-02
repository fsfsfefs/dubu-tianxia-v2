"""Validated HTTP request contracts, independent of application startup."""
from pydantic import BaseModel, Field, field_validator
import base64
from io import BytesIO
from PIL import Image

MAX_CHAT_IMAGE_BYTES = 20 * 1024 * 1024
MAX_CHAT_IMAGE_BASE64_LENGTH = 4 * ((MAX_CHAT_IMAGE_BYTES + 2) // 3)

class ProfileInput(BaseModel):
    id: str | None = None
    name: str = Field(min_length=1, max_length=80)
    endpoint: str
    model: str
    api_key: str | None = None
    temperature: float = 0.2
    max_tokens: int = 2048
    is_default: bool = False


class DocumentUpdateInput(BaseModel):
    title: str = Field(min_length=1, max_length=160)


class FolderInput(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class FolderMoveInput(BaseModel):
    folder_id: str | None = None


class EmbeddingDownloadInput(BaseModel):
    model_name: str = Field(min_length=1, max_length=200)


class EmbeddingSelectionInput(BaseModel):
    model_id: str = Field(min_length=1, max_length=200)


class IndexTaskInput(BaseModel):
    document_ids: list[str] = Field(min_length=1, max_length=20)


class ChatInput(BaseModel):
    images: list[str] = Field(default_factory=list, max_length=4)

    @field_validator("images")
    @classmethod
    def validate_images(cls, values):
        formats = {"image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WEBP"}
        for value in values:
            header, separator, encoded = value.partition(",")
            mime = header.removeprefix("data:").removesuffix(";base64")
            if not separator or header != f"data:{mime};base64" or mime not in formats or len(encoded) > MAX_CHAT_IMAGE_BASE64_LENGTH:
                raise ValueError("图片仅支持PNG/JPEG/WebP，每张不超过20MB。")
            try:
                data = base64.b64decode(encoded, validate=True)
                if not data or len(data) > MAX_CHAT_IMAGE_BYTES:
                    raise ValueError("image too large")
                with Image.open(BytesIO(data)) as image:
                    if image.format != formats[mime] or image.width * image.height > 20_000_000:
                        raise ValueError("invalid image format or dimensions")
                    image.verify()
            except Exception as error:
                raise ValueError("图片无效、损坏或过大，请重新选择。") from error
        return values

    document_id: str | None = None
    document_ids: list[str] = Field(default_factory=list, max_length=12)
    profile_id: str
    excerpt: str = Field(default="", max_length=12000)
    question: str = Field(min_length=1, max_length=4000)
    history: list[dict[str, str]] = Field(default_factory=list, max_length=24)
    page_number: int | None = Field(default=None, ge=1)
    max_tokens: int | None = Field(default=None, ge=1, le=16384)
    use_web: bool = False
    use_rag: bool = False
    use_agent: bool = False
    persist_history: bool = True
    verify_citations: bool = True


class PositionInput(BaseModel):
    page_number: int = Field(ge=1)
    page_offset: float = Field(default=0.0, ge=0.0, le=1.0)
    zoom: float = Field(ge=0.5, le=3.0)


class OcrPageInput(BaseModel):
    text: str = Field(default="", max_length=100000)


MAX_CHAPTER_SUMMARY_CHARS = 50_000
MAX_IMPORTED_CHAPTER_CHARS = 300_000
IMPORTED_CHAPTER_PREFIX = "【人工导入与拓展】\n"


class ChapterSummaryInput(BaseModel):
    chapter_key: str = Field(min_length=1, max_length=500)
    title: str = Field(min_length=1, max_length=500)
    start_page: int = Field(ge=1)
    end_page: int = Field(ge=1)
    depth: int = Field(ge=0, le=20)
    content: str = Field(min_length=1, max_length=MAX_CHAPTER_SUMMARY_CHARS)


class ChapterSummarySaveInput(ChapterSummaryInput):
    content: str = Field(min_length=1, max_length=MAX_IMPORTED_CHAPTER_CHARS + len(IMPORTED_CHAPTER_PREFIX))

    @field_validator("content")
    @classmethod
    def validate_content(cls, value):
        if value.startswith(IMPORTED_CHAPTER_PREFIX):
            if not value.removeprefix(IMPORTED_CHAPTER_PREFIX).strip():
                raise ValueError("导入的小章内容不能为空。")
        elif len(value) > MAX_CHAPTER_SUMMARY_CHARS:
            raise ValueError(f"章节总结最多 {MAX_CHAPTER_SUMMARY_CHARS} 字符。")
        return value


class OutlineEntryInput(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    page: int = Field(ge=1)
    depth: int = Field(ge=0, le=20)


class LearningStructureImportInput(BaseModel):
    outline: list[OutlineEntryInput] = Field(default_factory=list, max_length=1000)
    summaries: list[ChapterSummaryInput] = Field(default_factory=list, max_length=1001)


class HighlightRect(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    width: float = Field(gt=0, le=1)
    height: float = Field(gt=0, le=1)


class HighlightInput(BaseModel):
    page_number: int = Field(ge=1)
    text: str = Field(min_length=1, max_length=12000)
    rects: list[HighlightRect] = Field(default_factory=list, max_length=1200)
    color: str = Field(default="yellow", pattern="^(yellow|green|blue|pink|black|red)$")
    comment: str = Field(default="", max_length=12000)
    tags: list[str] = Field(default_factory=list, max_length=30)


class HighlightUpdateInput(BaseModel):
    color: str = Field(pattern="^(yellow|green|blue|pink|black|red)$")
    comment: str = Field(default="", max_length=12000)
    tags: list[str] = Field(default_factory=list, max_length=30)


class NoteInput(BaseModel):
    page_number: int | None = Field(default=None, ge=1)
    excerpt: str = Field(default="", max_length=12000)
    content: str = Field(min_length=1, max_length=20000)
    title: str = Field(default="", max_length=300)
    tags: list[str] = Field(default_factory=list, max_length=30)
    pinned: bool = False


class NoteUpdateInput(BaseModel):
    content: str = Field(min_length=0, max_length=20000)
    title: str = Field(default="", max_length=300)
    tags: list[str] = Field(default_factory=list, max_length=30)
    pinned: bool = False


MAX_FLASHCARD_QUESTION_LENGTH = 12000


class FlashcardGenerateInput(BaseModel):
    profile_id: str
    page_number: int | None = Field(default=None, ge=1)
    excerpt: str = Field(min_length=1, max_length=12000)
    count: int | None = Field(default=None, ge=1)


class FlashcardInput(BaseModel):
    page_number: int | None = Field(default=None, ge=1)
    source_excerpt: str = Field(default="", max_length=12000)
    question: str = Field(min_length=1, max_length=MAX_FLASHCARD_QUESTION_LENGTH)
    answer: str = Field(min_length=1, max_length=4000)
    explanation: str = Field(default="", max_length=12000)


class FlashcardUpdateInput(BaseModel):
    question: str = Field(min_length=1, max_length=MAX_FLASHCARD_QUESTION_LENGTH)
    answer: str = Field(min_length=1, max_length=4000)
    explanation: str | None = Field(default=None, max_length=12000)


class FlashcardReviewInput(BaseModel):
    mastered: bool


class SummaryTaskInput(BaseModel):
    imported_leaf_index: int | None = Field(default=None, ge=0)
    document_id: str
    profile_id: str
    outline: list[dict] = Field(min_length=1, max_length=1000)
    chapter_index: int | None = Field(default=None, ge=0)


class SummaryCheckpointInput(BaseModel):
    content: str = Field(min_length=1, max_length=50000)


class ProfileTestInput(BaseModel):
    id: str | None = None
    endpoint: str
    model: str
    api_key: str | None = None
    temperature: float = 0.2
    max_tokens: int = 2048


class OutlineGenerateInput(BaseModel):
    profile_id: str = Field(min_length=1, max_length=100)


class OutlineSaveInput(BaseModel):
    outline: list[OutlineEntryInput] = Field(min_length=1, max_length=1000)
    expected_revision: str = Field(min_length=64, max_length=64)


class StickyNoteInput(BaseModel):
    note_id: str | None = None
    page_number: int = Field(ge=1)
    content: str = Field(default="", max_length=20000)
    keep_image_ids: list[str] = Field(default_factory=list, max_length=1000)


class InkMarkInput(BaseModel):
    member_ids: list[str] = Field(min_length=1, max_length=10000)
    region_id: str = Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9:_-]+$")
    name: str = Field(default="", max_length=120)


class FlashcardCategoryInput(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    new_name: str | None = Field(default=None, min_length=1, max_length=80)


class FlashcardMoveInput(BaseModel):
    category: str = Field(default="", max_length=80)


class PageEditInput(BaseModel):
    expected_revision: str = Field(pattern=r'^[a-f0-9]{64}$')
    pages: list[int | None] = Field(min_length=1, max_length=10000)
