"""Assemble an Apple Silicon .app from official Darwin binaries and Darwin wheels.

No Windows binaries are renamed. ZIP Unix permissions and symlinks are preserved.
This can be assembled on Windows; native execution still needs a real Mac.
"""
import hashlib
import importlib.metadata
import io
import json
import os
import posixpath
from pathlib import Path,PurePosixPath
import plistlib
import stat
import struct
import tarfile
import zipfile

from packaging.markers import default_environment
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

ROOT=Path(__file__).resolve().parents[1]
CACHE=ROOT/'build-assets'
WHEELS=CACHE/'macos-wheels'
APP='SmartInvoiceWorkbench.app'
RES=f'{APP}/Contents/Resources'
WORK=f'{RES}/workbench'
PYTHON=f'{RES}/runtime/python'
SITE=f'{PYTHON}/lib/python3.12/site-packages'


def wheels_for_darwin():
    available={}
    for path in WHEELS.glob('*.whl'):
        with zipfile.ZipFile(path) as wheel:
            meta=next(n for n in wheel.namelist() if n.endswith('.dist-info/METADATA'))
            from email.parser import BytesParser
            data=BytesParser().parsebytes(wheel.read(meta))
            available[canonicalize_name(data['Name'])]=(path,data)
    environment={**default_environment(),'os_name':'posix','sys_platform':'darwin','platform_system':'Darwin',
                 'platform_machine':'arm64','python_version':'3.12','python_full_version':'3.12.15','extra':''}
    required=[Requirement(line) for line in (ROOT/'requirements-macos.txt').read_text().splitlines() if line and not line.startswith('#')]
    required += [Requirement('pywebview==6.2.1'),Requirement('proxy_tools==0.1.0')]
    chosen={}
    while required:
        req=required.pop()
        if req.marker and not req.marker.evaluate(environment):
            continue
        name=canonicalize_name(req.name)
        if name not in available:
            raise ValueError(f'Missing Darwin dependency: {req}')
        path,data=available[name]
        if data['Version'] not in req.specifier:
            raise ValueError(f'Dependency version mismatch: {req}, found {data["Version"]}')
        if name not in chosen:
            chosen[name]=(path,data)
            required.extend(Requirement(dep) for dep in data.get_all('Requires-Dist',[]))
    return chosen


def verify_arm64(data,name):
    magic=data[:4]
    if magic in (b'\xcf\xfa\xed\xfe',b'\xce\xfa\xed\xfe'):
        assert struct.unpack('<I',data[4:8])[0]==0x0100000c, f'Non-arm64 Mach-O: {name}'
    elif magic==b'\xca\xfe\xba\xbe':
        count=struct.unpack('>I',data[4:8])[0]
        assert any(struct.unpack('>I',data[8+i*20:12+i*20])[0]==0x0100000c for i in range(count)), name
    elif name.endswith(('.so','.dylib')):
        raise ValueError('Unexpected native binary format: '+name)


def build():
    chosen=wheels_for_darwin()
    output=ROOT/'release/SmartInvoiceWorkbench-macOS-AppleSilicon.zip'
    output.parent.mkdir(exist_ok=True)
    runtime=CACHE/'cpython-3.12.15+20261020-aarch64-apple-darwin-install_only_stripped.tar.gz'
    written=set()
    manifest=[]
    with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as package:
        def add(name,data,mode=0o100644):
            # pywebview's universal wheel includes WinForms/WebView2 DLLs;
            # Cocoa uses PyObjC, so these do not belong in a Darwin app.
            if name.lower().endswith(('.exe','.dll','.pyd')):
                return
            if name in written:
                return
            assert '..' not in PurePosixPath(name).parts and not name.startswith('/')
            if not stat.S_ISLNK(mode):
                verify_arm64(data,name)
            item=zipfile.ZipInfo(name)
            item.create_system=3
            item.external_attr=mode<<16
            item.compress_type=zipfile.ZIP_DEFLATED
            package.writestr(item,data)
            written.add(name)

        with tarfile.open(runtime) as archive:
            for item in archive:
                if item.isdir():
                    continue
                relative=PurePosixPath(item.name).relative_to('python')
                destination=f'{PYTHON}/{relative}'
                if item.issym():
                    assert not item.linkname.startswith('/'), item.linkname
                    add(destination,item.linkname.encode(),stat.S_IFLNK|0o777)
                elif item.isfile() or item.islnk():
                    add(destination,archive.extractfile(item).read(),stat.S_IFREG|item.mode)

        for name,(path,meta) in sorted(chosen.items()):
            manifest.append({'name':meta['Name'],'version':meta['Version'],'wheel':path.name,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()})
            with zipfile.ZipFile(path) as wheel:
                for entry in wheel.infolist():
                    if entry.is_dir():
                        continue
                    member=PurePosixPath(entry.filename)
                    if '.data' in member.parts[0]:
                        category=member.parts[1]
                        if category not in ('purelib','platlib'):
                            continue
                        member=PurePosixPath(*member.parts[2:])
                    mode=entry.external_attr>>16 or 0o100644
                    # Windows-built pure wheels may have DOS modes; always set file type.
                    if stat.S_IFMT(mode)==0:
                        mode=stat.S_IFREG|0o644
                    add(f'{SITE}/{member}',wheel.read(entry),mode)

        for directory in (ROOT/'backend',ROOT/'frontend/dist'):
            for path in directory.rglob('*'):
                if path.is_file() and '__pycache__' not in path.parts:
                    add(f'{WORK}/{path.relative_to(ROOT).as_posix()}',path.read_bytes())
        for filename in ('launcher.py','README.md','THIRD_PARTY_NOTICES.md','requirements-macos.txt','电脑配置与Mac说明.md'):
            add(f'{WORK}/{filename}',(ROOT/filename).read_bytes())
        add(f'{WORK}/macos-dependencies.json',json.dumps(manifest,indent=2).encode())
        add(f'{WORK}/runtime-sources.json',(CACHE/'runtime-sources.json').read_bytes())
        with tarfile.open(CACHE/'rarmacos-arm-723.tar.gz') as archive:
            add(f'{WORK}/runtime/unrar/unrar',archive.extractfile('rar/unrar').read(),0o100755)
            add(f'{WORK}/runtime/unrar/license.txt',archive.extractfile('rar/license.txt').read())
        if (ROOT/'runtime/unrar/license.txt').is_file():
            add(f'{WORK}/runtime/unrar/UnRAR-FREEWARE-LICENSE.txt',(ROOT/'runtime/unrar/license.txt').read_bytes())
        launch='''#!/bin/sh
set -eu
CONTENTS="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
RESOURCES="$CONTENTS/Resources"
export PYTHONNOUSERSITE=1
export PYTHONDONTWRITEBYTECODE=1
unset PYTHONHOME PYTHONPATH
cd "$RESOURCES/workbench"
exec "$RESOURCES/runtime/python/bin/python3.12" "$RESOURCES/workbench/launcher.py" "$@"
'''
        add(f'{APP}/Contents/MacOS/SmartInvoiceWorkbench',launch.encode(),0o100755)
        plist={'CFBundleName':'票据识别工作台','CFBundleDisplayName':'票据识别工作台','CFBundleIdentifier':'com.smartinvoice.workbench',
               'CFBundleExecutable':'SmartInvoiceWorkbench','CFBundlePackageType':'APPL','CFBundleShortVersionString':'1.1.0',
               'CFBundleVersion':'1.1.0','LSMinimumSystemVersion':'13.0','LSArchitecturePriority':['arm64'],
               'NSHighResolutionCapable':True}
        add(f'{APP}/Contents/Info.plist',plistlib.dumps(plist))
        add('Mac使用说明.txt',('Apple 芯片 M1 或更新机型，macOS 13 或更新版本。\n解压后将 SmartInvoiceWorkbench.app 拖到“应用程序”，再打开。\n内置 Python、RapidOCR 模型和 UnRAR，使用时无需下载安装依赖或联网。\n本包尚未在真实 Mac 上执行验证，且未使用 Apple 开发者证书签名、公证；系统可能阻止首次打开。请按系统提示处理，不要关闭系统安全保护。\n数据目录：~/Library/Application Support/SmartInvoiceWorkbench/\n云端凭据保存到 macOS 钥匙串，首次保存可能出现系统授权提示。\n').encode('utf-8'))
    (ROOT/'requirements-macos-lock.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
    # Inspect the actual deliverable: paths, model files, executable permissions and architecture.
    with zipfile.ZipFile(output) as archive:
        names=set(archive.namelist())
        assert archive.testzip() is None
        for entry in archive.infolist():
            if stat.S_ISLNK(entry.external_attr>>16):
                target=archive.read(entry).decode()
                resolved=posixpath.normpath(posixpath.join(str(PurePosixPath(entry.filename).parent),target))
                assert resolved.startswith(APP+'/'), 'Escaping symlink: '+entry.filename
                assert resolved in names or any(n.startswith(resolved+'/') for n in names), 'Broken symlink: '+entry.filename
        for required in (f'{APP}/Contents/MacOS/SmartInvoiceWorkbench',f'{PYTHON}/bin/python3.12',
                         f'{WORK}/runtime/unrar/unrar',f'{WORK}/frontend/dist/index.html',
                         f'{SITE}/rapidocr_onnxruntime/models/ch_PP-OCRv4_det_infer.onnx',
                         f'{SITE}/rapidocr_onnxruntime/models/ch_PP-OCRv4_rec_infer.onnx',
                         f'{SITE}/rapidocr_onnxruntime/models/ch_ppocr_mobile_v2.0_cls_infer.onnx'):
            assert required in names,required
        assert not any(name.endswith(('.exe','.dll','.pyd')) for name in names), 'Windows binary leaked into Darwin package'
        for required in (f'{APP}/Contents/MacOS/SmartInvoiceWorkbench',f'{PYTHON}/bin/python3.12',f'{WORK}/runtime/unrar/unrar'):
            assert archive.getinfo(required).external_attr>>16 & 0o111
    print('Mac app assembled and statically validated:',output,round(output.stat().st_size/1024**2,1),'MB')
    print('Native execution verification: pending a real Apple Silicon Mac')


if __name__=='__main__':
    build()
