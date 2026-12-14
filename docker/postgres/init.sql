-- Initialisation des schémas PostgreSQL pour Namp'lee
-- Base principale (namplee)
CREATE SCHEMA IF NOT EXISTS cms;
CREATE SCHEMA IF NOT EXISTS commerce;
CREATE SCHEMA IF NOT EXISTS auth;

-- Base isolée pour les tests d'intégration (namplee_test)
SELECT 'CREATE DATABASE namplee_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'namplee_test')\gexec

\connect namplee_test
CREATE SCHEMA IF NOT EXISTS cms;
CREATE SCHEMA IF NOT EXISTS commerce;
CREATE SCHEMA IF NOT EXISTS auth;
