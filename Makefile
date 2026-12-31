.PHONY: dev backend frontend test

# Starts the backend and the frontend together. Press Ctrl+C to stop both.
dev:
	$(MAKE) -j2 backend frontend

backend:
	cd backend && uv run uvicorn app.main:app --reload --port 8000

frontend: frontend/node_modules
	cd frontend && npm run dev

# Installs the frontend packages on the first run and whenever the lock file changes.
frontend/node_modules: frontend/package-lock.json
	cd frontend && npm install
	touch frontend/node_modules

test:
	cd backend && uv run pytest
