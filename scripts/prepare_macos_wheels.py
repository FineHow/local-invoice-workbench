"""Download only Darwin wheels and build proxy_tools' pure Python wheel."""
from pathlib import Path
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
TARGET=ROOT/'build-assets/macos-wheels'
TARGET.mkdir(parents=True,exist_ok=True)

def run(*args):
    subprocess.run([sys.executable,'-m','pip',*args],check=True,cwd=ROOT)

if __name__=='__main__':
    run('download','--index-url','https://pypi.org/simple','--dest',str(TARGET),'--platform','macosx_13_0_arm64',
        '--python-version','312','--implementation','cp','--abi','cp312','--only-binary=:all:','-r','requirements-macos.txt')
    run('download','--index-url','https://pypi.org/simple','--no-deps','--dest',str(TARGET),'pywebview==6.2.1')
    run('wheel','--no-deps','--wheel-dir',str(TARGET),'proxy_tools==0.1.0')
