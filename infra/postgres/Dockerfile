# Bootstrap script and SQL baked into the image: the hosting provider allows no host folder mounts (ADR-0016).
FROM postgres:18.7-alpine3.24
COPY bootstrap.sh /bootstrap/bootstrap.sh
COPY sql /bootstrap/sql
