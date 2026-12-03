"""Download official redistributable runtimes at build time, never at app runtime."""
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile

import httpx

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT/'build-assets'
CACHE.mkdir(exist_ok=True)
SOURCES = {
    'winrar-x64-723.exe': ('https://www.rarlab.com/rar/winrar-x64-723.exe','8ff0daf3ed564cc743c0e23ff2e253997ffc74460f9673f0b6dd037b2db4ce7b'),
    'rarmacos-arm-723.tar.gz': ('https://www.rarlab.com/rar/rarmacos-arm-723.tar.gz','68b393c000758d477fde43c955ff7542f12f76f3f5e87cdda923152fc791bd4d'),
}


def download(url,path,expected):
    if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest()==expected:
        return
    with httpx.Client(timeout=180,follow_redirects=True) as client:
        with client.stream('GET',url) as response:
            response.raise_for_status()
            temp=path.with_suffix(path.suffix+'.part')
            with temp.open('wb') as stream:
                for chunk in response.iter_bytes():
                    stream.write(chunk)
    digest=hashlib.sha256(temp.read_bytes()).hexdigest()
    if digest != expected:
        temp.unlink()
        raise ValueError('Runtime SHA-256 mismatch: '+path.name)
    temp.replace(path)
    print('Downloaded and verified:',path.name,flush=True)


def prepare(include_python=False):
    for name,(url,digest) in SOURCES.items():
        download(url,CACHE/name,digest)
    if os.name=='nt':
        body=(CACHE/'winrar-x64-723.exe').read_bytes()
        archive=CACHE/'winrar-stable.rar'
        archive.write_bytes(body[body.index(b'Rar!\x1a\x07'):])
        target=ROOT/'runtime/unrar'
        target.mkdir(parents=True,exist_ok=True)
        subprocess.run(['tar','-xf',str(archive),'-C',str(target),'UnRAR.exe'],check=True)
        # UnRAR's freeware notice, included in the official standalone distribution.
        notice=target/'license.txt'
        if not notice.exists():
            with tarfile.open(CACHE/'rarmacos-arm-723.tar.gz') as rar:
                # RAR's license includes the free redistributable UnRAR exception.
                notice.write_bytes(rar.extractfile('rar/license.txt').read())
    if include_python:
        release=httpx.get('https://api.github.com/repos/astral-sh/python-build-standalone/releases/tags/20261020',timeout=60).json()
        asset=next(a for a in release['assets'] if a['name']=='cpython-3.12.15+20261020-aarch64-apple-darwin-install_only_stripped.tar.gz')
        digest=asset['digest'].removeprefix('sha256:')
        download(asset['browser_download_url'],CACHE/asset['name'],digest)
        sources={**{name:{'url':url,'sha256':sha} for name,(url,sha) in SOURCES.items()},asset['name']:{'url':asset['browser_download_url'],'sha256':digest}}
        (CACHE/'runtime-sources.json').write_text(json.dumps(sources,indent=2),encoding='utf-8')


if __name__=='__main__':
    import sys
    prepare('--macos' in sys.argv)
