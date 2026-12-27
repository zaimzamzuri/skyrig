#!/bin/bash
# Makes the official starter of a framework in the folder app/, with nothing in it that is made for Skyrig except what docs/GUIDE.md asks for.
set -euo pipefail
case "$1" in
  laravel) composer create-project --quiet --no-interaction laravel/laravel app ;;
  symfony) composer create-project --quiet --no-interaction symfony/skeleton app; (cd app && composer require --quiet --no-interaction webapp && printf '<?php\nnamespace App\\Controller;\nuse Symfony\\Component\\HttpFoundation\\Response;\nuse Symfony\\Component\\Routing\\Attribute\\Route;\nclass HomeController { #[Route("/")] public function home(): Response { return new Response("<h1>Symfony is here</h1>"); } }\n' > src/Controller/HomeController.php) ;;
  slim) mkdir app; (cd app && composer require --quiet --no-interaction slim/slim slim/psr7 && mkdir public && printf '<?php\nrequire __DIR__ . "/../vendor/autoload.php";\n$app = Slim\\Factory\\AppFactory::create();\n$app->get("/", function ($q, $r) { $r->getBody()->write("<h1>Slim is here</h1>"); return $r; });\n$app->run();\n' > public/index.php) ;;
  nextjs) npx --yes create-next-app@latest app --ts --app --no-eslint --no-tailwind --no-src-dir --import-alias '@/*' --use-npm --yes --skip-install; (cd app && npm install --package-lock-only --ignore-scripts --no-audit --no-fund) ;;
  nuxt) npx --yes nuxi@latest init app --packageManager npm --gitInit=false --no-install --template minimal --no-modules; (cd app && npm install --package-lock-only --ignore-scripts --no-audit --no-fund) ;;
  sveltekit) npx --yes sv@latest create app --template minimal --types ts --no-add-ons --no-install; (cd app && npm install -D --package-lock-only --ignore-scripts --no-audit --no-fund @sveltejs/adapter-node && sed -i 's/adapter-auto/adapter-node/' $(grep -ls adapter-auto svelte.config.js vite.config.ts || true)) ;;
  nestjs) npx --yes @nestjs/cli@latest new app --package-manager npm --skip-git --skip-install; (cd app && npm install --package-lock-only --ignore-scripts --no-audit --no-fund) ;;
  django) pip install --quiet django; mkdir app; (cd app && django-admin startproject mysite . && printf 'django\ngunicorn\ndj-database-url\npsycopg[binary]\n' > requirements.txt && printf '\nimport dj_database_url\nDATABASES = {"default": dj_database_url.config(default="sqlite:////tmp/db.sqlite3")}\nALLOWED_HOSTS = ["*"]\n' >> mysite/settings.py) ;;
  rails) sudo gem install --no-document rails; export BUNDLE_PATH=vendor/bundle; rails new app --database=postgresql --skip-solid --skip-git --skip-docker --skip-kamal --skip-thruster --quiet; (cd app && sed -i 's/^  # root .*/  root to: proc { [200, { "content-type" => "text\/html" }, ["<h1>Rails is here<\/h1>"]] }/' config/routes.rb) ;;
  spring) curl -fsS 'https://start.spring.io/starter.tgz?type=maven-project&dependencies=web&baseDir=app&name=demo' | tar -xz; printf 'package com.example.demo;\nimport org.springframework.web.bind.annotation.*;\n@RestController class Home { @GetMapping("/") String home() { return "<h1>Spring Boot is here</h1>"; } }\n' > app/src/main/java/com/example/demo/Home.java ;;
  aspnet) dotnet new webapp -o app --no-restore --framework net10.0 ;;
  *) echo "No such starter: $1" >&2; exit 2 ;;
esac
