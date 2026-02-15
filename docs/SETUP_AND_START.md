# Setup and Start

## Prerequisites
- Python 3.11-3.12 (recommended: 3.12)
- Node 18+
- Docker Desktop + Docker Compose
- Optional system tools for forensics and media pipelines: Tesseract OCR, Poppler, ffmpeg
- Python 3.13 is not yet supported by pinned backend dependencies (`torch`, `coqui-tts` wheels).

## Backend dependencies
1. Create a virtual environment
```
uv python install 3.12
uv venv --python 3.12 .venv
source .venv/bin/activate
python --version
```
Alternative one-command bootstrap:
```
./scripts/bootstrap-python-env.sh
```
2. Install Python requirements
```
pip install -r backend/requirements.txt
```

If local installs were interrupted, reset and rebuild:
```
rm -rf .venv
./scripts/bootstrap-python-env.sh
```
If you are on an external macOS volume and see `Ignoring invalid distribution -...`, clear AppleDouble sidecars first:
```
find . -name '._*' -type f -delete
find . -name '.__*' -type f -delete
rm -rf .venv
./scripts/bootstrap-python-env.sh
```

## Frontend dependencies
1. Install Node dependencies
```
npm --prefix frontend install
```

## Start (Docker, recommended)
1. Dev profile (fastest, Vite UI)
```
./scripts/start-stack.sh --mode dev
```
2. Prod profile (one-click)
```
./scripts/run-prod.sh
```
3. Prod profile with voice services
```
./scripts/run-prod.sh --voice
```
4. Direct compose (no helper script)
```
docker compose --profile dev up -d
# or
docker compose --profile prod up -d
```

## Start (local dev, no Docker)
1. Backend API
```
uvicorn backend.app.main:app --reload
```
2. Frontend UI
```
npm --prefix frontend run dev
```

## Provider keys and model selection
- Configure provider API keys and base URLs in the Settings UI.
- Supported providers: OpenAI, Gemini, OpenRouter, LocalAI, LM Studio, Ollama, Hugging Face.
- Use the "Refresh models" button in Settings to pull model lists from each provider.

## Default ports
- API: http://localhost:8000
- UI (dev): http://localhost:5173
- UI (prod): http://localhost
- Neo4j: http://localhost:7474
- Qdrant: http://localhost:6333/dashboard
