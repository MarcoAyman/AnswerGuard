# AnswerGuard targets. Every Python command runs in the uv venv.
SHELL := /bin/bash
.DEFAULT_GOAL := help
UV ?= uv
AG = $(UV) run python -m answerguard
PROVIDER_FLAG = $(if $(PROVIDER),--provider $(PROVIDER),)

.PHONY: help sync models eval ask dashboard export readme test lint fmt

help:
	@echo "make sync | models | eval [PROVIDER=ollama] | ask Q=\"...\" [ALL=1] [PROVIDER=ollama] | dashboard | readme"
	@echo "make test | lint | fmt"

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

dashboard: ## Streamlit on 127.0.0.1:8501
	$(UV) run streamlit run dashboard/app.py --server.address 127.0.0.1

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
