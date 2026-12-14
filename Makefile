.PHONY: up down reset health logs

up:
	docker compose up -d --build

down:
	docker compose down

reset:
	docker compose down -v --remove-orphans
	docker compose up -d --build

health:
	docker compose exec api node dist/health-check.js

logs:
	docker compose logs -f --tail=50
