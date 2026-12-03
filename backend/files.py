"""Bounded streaming expansion, including nested ZIP/RAR, without extractall."""
import io
import os
import re
import shutil
import stat
import zipfile
from pathlib import PurePosixPath

import rarfile
import pymupdf as fitz
from PIL import Image, ImageOps
from .storage import ROOT, RESOURCES

IMAGES = {'.png', '.jpg', '.jpeg', '.bmp', '.webp', '.tif', '.tiff'}
SUPPORTED = IMAGES | {'.pdf', '.zip', '.rar'}
MAX_FILE = 100 * 1024 * 1024
MAX_EXPANDED = 500 * 1024 * 1024
MAX_ENTRIES = 1000
MAX_PAGES = 500
Image.MAX_IMAGE_PIXELS = 40_000_000

def configure_rar():
    executable = 'UnRAR.exe' if os.name == 'nt' else 'unrar'
    for base in (ROOT, RESOURCES):
        path = base / 'runtime' / 'unrar' / executable
        if path.is_file():
            rarfile.UNRAR_TOOL = str(path)
            rarfile.tool_setup(unrar=True, unar=False, bsdtar=False, sevenzip=False, sevenzip2=False, force=True)
            return path
    external = shutil.which('unrar')
    if external:
        rarfile.UNRAR_TOOL = external
        rarfile.tool_setup(unrar=True, unar=False, bsdtar=False, sevenzip=False, sevenzip2=False, force=True)
        return Path(external)
    raise ValueError('缺少随软件携带的 UnRAR 解码器，请重新解压完整软件包')


class Budget:
    def __init__(self):
        self.size, self.count, self.pages = 0, 0, 0

    def read(self, stream, expected=None):
        if expected is not None and (expected > MAX_FILE or self.size + expected > MAX_EXPANDED):
            raise ValueError('解包大小超限（单文件 100MB，累计 500MB）')
        chunks, size = [], 0
        while chunk := stream.read(1024 * 1024):
            size += len(chunk)
            self.size += len(chunk)
            if size > MAX_FILE or self.size > MAX_EXPANDED:
                raise ValueError('解包大小超限')
            chunks.append(chunk)
        return b''.join(chunks)


def safe_member(name):
    name = name.replace('\\', '/')
    parts = PurePosixPath(name).parts
    if not parts or name.startswith('/') or re.match(r'^[A-Za-z]:', name) or '..' in parts or ':' in name or '\x00' in name:
        raise ValueError('压缩包包含不安全路径')
    return name


def expand(name, content, budget, depth=0):
    """Yield (display name, bytes, error). A bad archive does not hide valid siblings."""
    suffix = PurePosixPath(name).suffix.lower()
    if suffix not in ('.zip', '.rar'):
        if suffix in SUPPORTED:
            yield name, content, None
        else:
            yield name, None, '不支持的文件类型'
        return
    if depth >= 4:
        yield name, None, '压缩包嵌套超过 4 层'
        return
    try:
        if suffix == '.rar':
            configure_rar()
        archive = zipfile.ZipFile(io.BytesIO(content)) if suffix == '.zip' else rarfile.RarFile(io.BytesIO(content))
        with archive:
            for info in archive.infolist():
                if info.is_dir() if suffix == '.zip' else info.isdir():
                    continue
                budget.count += 1
                if budget.count > MAX_ENTRIES:
                    raise ValueError('压缩包文件数量超过 1000')
                try:
                    member = safe_member(info.filename)
                    if suffix == '.zip' and stat.S_ISLNK(info.external_attr >> 16):
                        raise ValueError('不支持符号链接')
                    if suffix == '.rar' and (info.is_symlink() or getattr(info, 'file_redir', None)):
                        raise ValueError('不支持链接条目')
                    if member.startswith('__MACOSX/') or PurePosixPath(member).name.startswith('.'):
                        continue
                    with archive.open(info) as stream:
                        data = budget.read(stream, info.file_size)
                    yield from expand(f'{name}/{member}', data, budget, depth+1)
                except Exception as exc:
                    yield f'{name}/{info.filename}', None, str(exc)
    except Exception as exc:
        yield name, None, f'解压失败：{exc}；加密压缩包请先手动解密'


def pages(name, content, budget):
    suffix = PurePosixPath(name).suffix.lower()
    if suffix == '.pdf':
        with fitz.open(stream=content, filetype='pdf') as doc:
            if doc.needs_pass:
                raise ValueError('PDF 已加密，请先解密后导入')
            for idx, page in enumerate(doc):
                budget.pages += 1
                if budget.pages > MAX_PAGES:
                    raise ValueError('单批次页数超过 500')
                # Bound even maliciously large PDF page dimensions before rendering.
                edge = max(page.rect.width, page.rect.height)
                zoom = min(3, 3600 / max(edge, 1))
                pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
                yield idx+1, pix.tobytes('png'), pix.width, pix.height
    else:
        with Image.open(io.BytesIO(content)) as source:
            for idx in range(getattr(source, 'n_frames', 1)):
                budget.pages += 1
                if budget.pages > MAX_PAGES:
                    raise ValueError('单批次页数超过 500')
                source.seek(idx)
                image = ImageOps.exif_transpose(source).convert('RGB')
                image.thumbnail((3600, 3600))
                output = io.BytesIO()
                image.save(output, format='PNG')
                yield idx+1, output.getvalue(), image.width, image.height
