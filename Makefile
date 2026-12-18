# AnswerGuard targets. Every Python command runs in the uv venv; the console's web app builds with npm in web/.
SHELL := /bin/bash
.DEFAULT_GOAL := help
UV ?= uv
AG = $(UV) run python -m answerguard
PROVIDER_FLAG = $(if $(PROVIDER),--provider $(PROVIDER),)
WEB_SRC := $(shell find web/src web/public web/index.html web/vite.config.ts web/tsconfig.json web/package.json -type f 2>/dev/null)

.PHONY: help sync models eval ask dashboard export web web-test web-check web-live-check readme test lint fmt

help:
	@echo "make sync | models | eval [PROVIDER=ollama] | ask Q=\"...\" [ALL=1] [PROVIDER=ollama] | dashboard | web | export | readme"
	@echo "make test | lint | fmt | web-test | web-check | web-live-check (needs make dashboard running)"

sync:
	$(UV) sync --frozen

models: ## pull the base models and build the 32k-context tags named in config/settings.yaml
	ollama pull gemma4:12b-it-qat
	ollama pull qwen3.5:9b
	ollama create gemma4:12b-it-qat-32k -f config/ollama/gemma4-12b-it-qat-32k.Modelfile
	ollama create qwen3.5:9b-32k -f config/ollama/qwen3.5-9b-32k.Modelfile

eval: ## judge the labelled scripted answers and write metrics (stages 0-6)
	$(AG) eval $(PROVIDER_FLAG)

ask: ## the advisor answers Q (or all labelled questions with ALL=1), then hard-fail, judge, decide
	$(AG) ask $(if $(ALL),--all,--question "$(Q)") $(PROVIDER_FLAG)

web/node_modules/.package-lock.json: web/package-lock.json
	cd web && npm ci

web/dist/index.html: web/node_modules/.package-lock.json $(WEB_SRC)
	cd web && npm run build

web: web/dist/index.html ## build the console's web app into web/dist (only when its sources changed)

dashboard: web/dist/index.html ## the console on http://127.0.0.1:8502 (API + the web app built in web/dist)
	$(AG) serve

export: ## the console's static snapshot of the API bodies -> web/public/data/ (committed)
	$(AG) export

readme: ## latest eval run -> docs/results/ and the README results block
	$(AG) readme

test:
	$(UV) run pytest

lint:
	$(UV) run ruff check .
	$(UV) run ruff format --check .

fmt:
	$(UV) run ruff format .
	$(UV) run ruff check --fix .

web-test: web/node_modules/.package-lock.json ## as in CI: tsc, vitest and the vite build
	cd web && npx tsc --noEmit && npx vitest run && npx vite build

web-check: web/node_modules/.package-lock.json ## Playwright on the static build: screenshots at 1440x900 and 390x844, fails on console errors or horizontal scroll
	cd web && npx playwright install chromium && npx playwright test


web-live-check: web/node_modules/.package-lock.json ## opt-in, never in CI: start `make dashboard` first; asks one real question on local Ollama and watches it to its verdict
	cd web && npx playwright install chromium && npx playwright test --config playwright.live.config.ts
