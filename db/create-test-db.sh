#!/bin/sh
# Second database (<POSTGRES_DB>_test) so integration tests can reset their schema without touching dev data.
set -e
TEST_DB="${POSTGRES_DB}_test"
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "create database \"$TEST_DB\""
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$TEST_DB" -f /docker-entrypoint-initdb.d/01-schema.sql
