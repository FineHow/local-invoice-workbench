import importlib.metadata
import shutil
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
target = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root/'release/SmartInvoiceWorkbench'
notices = target/'third-party-licenses'
notices.mkdir(exist_ok=True)
for distribution in importlib.metadata.distributions():
    name = distribution.metadata['Name']
    destination = notices/name
    destination.mkdir(exist_ok=True)
    (destination/'PACKAGE.txt').write_text(f"{name} {distribution.version}\n{distribution.metadata.get('License-Expression') or distribution.metadata.get('License', '')}\n{distribution.metadata.get('Home-page', '')}\n", encoding='utf-8')
    for file in distribution.files or []:
        parts = file.parts
        if any(part.lower().startswith(('license','copying','notice')) for part in parts) and '.dist-info' in str(file):
            source = distribution.locate_file(file)
            if source.is_file():
                output = destination.joinpath(*parts[1:])
                output.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, output)
for package in ('react','react-dom','scheduler','lucide-react','tailwindcss'):
    source = root/'frontend/node_modules'/package
    for file in source.glob('*'):
        if file.is_file() and file.name.lower().startswith(('license','notice')):
            destination = notices/('npm-'+package)
            destination.mkdir(exist_ok=True)
            shutil.copy2(file,destination/file.name)
for name in ('THIRD_PARTY_NOTICES.md','requirements-lock.txt'):
    shutil.copy2(root/name,target/name)
