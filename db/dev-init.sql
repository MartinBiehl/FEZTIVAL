-- Roda uma vez, quando o volume do Postgres do compose.yaml (desenvolvimento)
-- e criado. O banco feztival ja vem de POSTGRES_DB; este e o descartavel do
-- `npm test`, apagado a cada execucao.
create database feztival_test;
