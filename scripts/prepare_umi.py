"""Reset machine-specific state when creating a portable release."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.umi_runtime import prepare_runtime

if __name__ == '__main__':
    prepare_runtime(Path(sys.argv[1]), clean=True)
