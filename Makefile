SHELL := /bin/bash

.PHONY: help dev prod migrate test clean smoke up down rebuild

help:
	@echo 'Targets:'
	@echo '  dev       - Start dev environment (auto migrations)'
	@echo '  prod      - Start prod compose (auto migrations)'
	@echo '  migrate   - Run migrations in dev container'
	@echo '  test      - Run tests locally'
	@echo '  smoke     - Full docker smoke (build, wait, smoke)'
	@echo '  clean     - Stop & remove volumes'
	@echo '  rebuild   - Clean & rebuild dev'

DEV_COMPOSE = docker-compose -f docker-compose.dev.yml

dev:
	npm run docker:dev

prod:
	docker-compose up --build

migrate:
	$(DEV_COMPOSE) run --rm app-dev npm run migrate

smoke:
	npm run docker:smoke

clean:
	$(DEV_COMPOSE) down -v || true
	docker-compose down -v || true

rebuild: clean dev

up:
	$(DEV_COMPOSE) up -d --build
	down:
	$(DEV_COMPOSE) down

test:
	npm test
