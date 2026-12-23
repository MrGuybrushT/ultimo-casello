.PHONY: up down logs test balance lan

up:
	docker compose up -d --build

# Anche per gli altri computer di casa
lan:
	INDIRIZZO=0.0.0.0 docker compose up -d --build

down:
	docker compose down

logs:
	docker compose logs -f

test:
	npm run typecheck && npm test

balance:
	npm run balance -- 40 3 1
