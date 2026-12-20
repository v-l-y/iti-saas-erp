# Migrations

Forward-only SQL scripts for databases created from an earlier `schema.sql`, named
`NNNN_description.sql` and applied in order (written for MySQL 8). A database created from the
current `schema.sql` already includes every migration. See ../../CONTRIBUTING.md.

| File | Change |
|---|---|
| `0001_district_belongs_to_state.sql` | A district must belong to the state on the same row (organizations, institutes, students, DST MoUs) |
