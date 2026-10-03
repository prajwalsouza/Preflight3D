from pathlib import Path
import os
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parent.parent

def settings():
    return {**dotenv_values(ROOT / '.env'), **os.environ}

DATA = Path(settings().get('PREFLIGHT_DATA_DIR') or ROOT / 'data')
DATA.mkdir(parents=True, exist_ok=True)
